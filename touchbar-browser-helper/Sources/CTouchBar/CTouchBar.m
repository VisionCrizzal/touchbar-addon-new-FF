#import "TouchBar.h"
#import <dlfcn.h>
#import <objc/message.h>
#import <objc/runtime.h>

static BOOL gHideSystemModalCloseButton = NO;
static __weak id gLastOverlay = nil;
static IMP gOrigUpdateCloseButton = NULL;
static IMP gOrigEscapeKeyPadding = NULL;

static void TouchBarSetBoolIvar(id obj, const char *name, BOOL value) {
  if (obj == nil) return;
  Ivar ivar = class_getInstanceVariable([obj class], name);
  if (ivar != NULL) {
    ptrdiff_t offset = ivar_getOffset(ivar);
    uint8_t *ptr = (uint8_t *)(__bridge void *)obj + offset;
    *ptr = value ? 1 : 0;
  }
}

static id TouchBarGetObjectIvar(id obj, const char *name) {
  if (obj == nil) return nil;
  Ivar ivar = class_getInstanceVariable([obj class], name);
  if (ivar == NULL) return nil;
  return object_getIvar(obj, ivar);
}

static void tb_swizzled_updateCloseButton(id self, SEL _cmd) {
  gLastOverlay = self;
  if (gHideSystemModalCloseButton) {
    TouchBarSetBoolIvar(self, "_showsCloseWhenInactive", NO);
  }

  if (gOrigUpdateCloseButton != NULL) {
    ((void (*)(id, SEL))gOrigUpdateCloseButton)(self, _cmd);
  }

  if (gHideSystemModalCloseButton) {
    id escViewer = TouchBarGetObjectIvar(self, "_escKeyViewer");
    if ([escViewer isKindOfClass:[NSStackView class]]) {
      NSStackView *stack = (NSStackView *)escViewer;
      stack.detachesHiddenViews = YES;
      for (NSView *subview in stack.subviews) {
        subview.hidden = YES;
      }
      stack.hidden = YES;
    } else if ([escViewer isKindOfClass:[NSView class]]) {
      ((NSView *)escViewer).hidden = YES;
    }

    id closeItem = TouchBarGetObjectIvar(self, "_systemCloseButtonItem");
    if ([closeItem isKindOfClass:[NSTouchBarItem class]]) {
      ((NSTouchBarItem *)closeItem).view.hidden = YES;
    }

    id colorView = TouchBarGetObjectIvar(self, "_colorView");
    if ([colorView isKindOfClass:[NSView class]]) {
      [(NSView *)colorView setNeedsLayout:YES];
    }
  }
}

static double tb_swizzled_escapeKeyPaddingForCloseButton(id self, SEL _cmd, BOOL isForCloseButton) {
  if (gHideSystemModalCloseButton && isForCloseButton) {
    return 0.0;
  }
  if (gOrigEscapeKeyPadding != NULL) {
    return ((double (*)(id, SEL, BOOL))gOrigEscapeKeyPadding)(self, _cmd, isForCloseButton);
  }
  return 0.0;
}

static void TouchBarInstallCloseButtonHooks(void) {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    Class overlayCls = NSClassFromString(@"NSSystemModalTouchBarOverlay");
    if (overlayCls != Nil) {
      SEL updateSel = NSSelectorFromString(@"_updateCloseButton");
      Method updateMethod = class_getInstanceMethod(overlayCls, updateSel);
      if (updateMethod != NULL) {
        gOrigUpdateCloseButton = method_setImplementation(updateMethod, (IMP)tb_swizzled_updateCloseButton);
      }
    }

    Class rowCls = NSClassFromString(@"_NSFunctionRow");
    if (rowCls != Nil) {
      SEL padSel = NSSelectorFromString(@"escapeKeyPaddingForCloseButton:");
      Method padMethod = class_getInstanceMethod(rowCls, padSel);
      if (padMethod != NULL) {
        gOrigEscapeKeyPadding = method_setImplementation(padMethod, (IMP)tb_swizzled_escapeKeyPaddingForCloseButton);
      }
    }
  });
}

void TouchBarHideSystemModalCloseButton(BOOL hide) {
  TouchBarInstallCloseButtonHooks();
  gHideSystemModalCloseButton = hide;
  DFRSystemModalShowsCloseBoxWhenFrontMost(!hide);

  id overlay = gLastOverlay;
  if (overlay != nil) {
    TouchBarSetBoolIvar(overlay, "_showsCloseWhenInactive", !hide);
    SEL updateSel = NSSelectorFromString(@"_updateCloseButton");
    if ([overlay respondsToSelector:updateSel]) {
      ((void (*)(id, SEL))objc_msgSend)(overlay, updateSel);
    }
  }
}

@interface EMFEmojiToken : NSObject
- (nullable NSString *)string;
@end

@interface EMFEmojiLocaleData : NSObject
+ (nullable instancetype)emojiLocaleDataWithLocaleIdentifier:(NSString *)identifier;
@end

@interface EMFEmojiCategory : NSObject
+ (nullable NSArray<NSString *> *)categoryIdentifierList;
+ (nullable instancetype)categoryWithIdentifier:(NSString *)identifier;
- (nullable NSString *)localizedName;
- (nullable NSArray<EMFEmojiToken *> *)emojiTokensForLocaleData:(nullable id)localeData;
@end

@interface EMFEmojiPreferences : NSObject
- (void)readEmojiDefaults;
- (nullable NSArray<EMFEmojiToken *> *)recentEmojis;
@end

@interface EMFEmojiSearchEngine : NSObject
- (nullable instancetype)initWithLocale:(NSLocale *)locale;
- (nullable NSArray *)performStringQuery:(NSString *)query;
@end

static BOOL TouchBarEnsureEmojiFoundationLoaded(void) {
  static BOOL sLoaded = NO;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    void *handle = dlopen(
      "/System/Library/PrivateFrameworks/EmojiFoundation.framework/EmojiFoundation",
      RTLD_LAZY
    );
    sLoaded = (handle != NULL);
  });
  return sLoaded;
}

static NSArray<NSString *> *TouchBarExtractEmojiStrings(NSArray *tokens) {
  if (![tokens isKindOfClass:[NSArray class]]) {
    return @[];
  }
  NSMutableArray<NSString *> *strings = [NSMutableArray arrayWithCapacity:tokens.count];
  for (id item in tokens) {
    if ([item isKindOfClass:[NSString class]]) {
      NSString *str = (NSString *)item;
      if (str.length > 0) {
        [strings addObject:str];
      }
    } else if ([item respondsToSelector:@selector(string)]) {
      NSString *str = [(EMFEmojiToken *)item string];
      if ([str isKindOfClass:[NSString class]] && str.length > 0) {
        [strings addObject:str];
      }
    }
  }
  return strings;
}

NSArray<NSDictionary<NSString *, id> *> *TouchBarLoadEmojiCategories(void) {
  if (!TouchBarEnsureEmojiFoundationLoaded()) {
    return @[];
  }

  Class catCls = NSClassFromString(@"EMFEmojiCategory");
  Class locCls = NSClassFromString(@"EMFEmojiLocaleData");
  Class prefCls = NSClassFromString(@"EMFEmojiPreferences");
  if (catCls == Nil || locCls == Nil) {
    return @[];
  }

  @try {
    if (![catCls respondsToSelector:@selector(categoryIdentifierList)] ||
        ![catCls respondsToSelector:@selector(categoryWithIdentifier:)] ||
        ![locCls respondsToSelector:@selector(emojiLocaleDataWithLocaleIdentifier:)]) {
      return @[];
    }

    NSArray<NSString *> *categoryIds = [catCls categoryIdentifierList];
    if (![categoryIds isKindOfClass:[NSArray class]]) {
      return @[];
    }

    id enLocaleData = [locCls emojiLocaleDataWithLocaleIdentifier:@"en"];
    NSMutableArray<NSDictionary<NSString *, id> *> *results =
      [NSMutableArray arrayWithCapacity:categoryIds.count];

    for (NSString *catId in categoryIds) {
      if (![catId isKindOfClass:[NSString class]] || catId.length == 0) {
        continue;
      }

      id category = [catCls categoryWithIdentifier:catId];
      if (category == nil) {
        continue;
      }

      NSString *name = catId;
      if ([category respondsToSelector:@selector(localizedName)]) {
        NSString *localized = [category localizedName];
        if ([localized isKindOfClass:[NSString class]] && localized.length > 0) {
          name = localized;
        }
      }

      NSArray<NSString *> *emojis = @[];
      if ([catId isEqualToString:@"EMFEmojiCategoryRecents"] && prefCls != Nil) {
        id prefs = [[prefCls alloc] init];
        if (prefs != nil && [prefs respondsToSelector:@selector(readEmojiDefaults)]) {
          [prefs readEmojiDefaults];
        }
        if (prefs != nil && [prefs respondsToSelector:@selector(recentEmojis)]) {
          NSArray *recentTokens = [prefs recentEmojis];
          emojis = TouchBarExtractEmojiStrings(recentTokens);
        }
      }

      if (emojis.count == 0 &&
          [category respondsToSelector:@selector(emojiTokensForLocaleData:)]) {
        NSArray *tokens = [category emojiTokensForLocaleData:enLocaleData];
        emojis = TouchBarExtractEmojiStrings(tokens);
      }

      [results addObject:@{
        @"id": catId,
        @"name": name,
        @"emojis": emojis,
      }];
    }

    return results;
  } @catch (NSException *exception) {
    NSLog(@"TouchBarLoadEmojiCategories failed: %@", exception);
    return @[];
  }
}

NSArray<NSString *> *TouchBarSearchEmojis(
  NSString *query,
  NSString *localeIdentifier,
  NSUInteger limit
) {
  if (query.length == 0 || limit == 0 || !TouchBarEnsureEmojiFoundationLoaded()) {
    return @[];
  }

  Class engineCls = NSClassFromString(@"EMFEmojiSearchEngine");
  if (engineCls == Nil) {
    return @[];
  }

  static NSMutableDictionary<NSString *, id> *sSearchEngines = nil;
  static NSObject *sEngineLock = nil;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    sSearchEngines = [[NSMutableDictionary alloc] init];
    sEngineLock = [[NSObject alloc] init];
  });

  NSString *normalizedLocale = [localeIdentifier hasPrefix:@"vi"] ? @"vi" : @"en";

  @try {
    id engine = nil;
    @synchronized (sEngineLock) {
      engine = sSearchEngines[normalizedLocale];
      if (engine == nil && [engineCls instancesRespondToSelector:@selector(initWithLocale:)]) {
        NSLocale *locale = [NSLocale localeWithLocaleIdentifier:normalizedLocale];
        engine = [[engineCls alloc] initWithLocale:locale];
        if (engine != nil) {
          sSearchEngines[normalizedLocale] = engine;
        }
      }
    }

    if (engine == nil || ![engine respondsToSelector:@selector(performStringQuery:)]) {
      return @[];
    }

    NSArray *rawResults = [engine performStringQuery:query];
    if (![rawResults isKindOfClass:[NSArray class]] || rawResults.count == 0) {
      return @[];
    }

    NSArray<NSString *> *allStrings = TouchBarExtractEmojiStrings(rawResults);
    if (allStrings.count <= limit) {
      return allStrings;
    }
    return [allStrings subarrayWithRange:NSMakeRange(0, limit)];
  } @catch (NSException *exception) {
    NSLog(@"TouchBarSearchEmojis failed: %@", exception);
    return @[];
  }
}
