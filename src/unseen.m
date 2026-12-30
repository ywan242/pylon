// Every window of a test copy, also those macOS or Chromium makes by itself (a list's menu, a date or colour picker, print,
// a warning), which JavaScript never hears of: see-through, not to be clicked, and never a reason to come to the front.
// Built by improve.js for the test copies' own Electron and loaded into it (DYLD_INSERT_LIBRARIES); no other program has it.
#import <AppKit/AppKit.h>
#import <objc/runtime.h>

static IMP swap(Class c, SEL s, id block) {
  Method m = class_getInstanceMethod(c, s);
  if (!m) return NULL;
  IMP was = method_getImplementation(m), now = imp_implementationWithBlock(block);
  if (!class_addMethod(c, s, now, method_getTypeEncoding(m))) method_setImplementation(class_getInstanceMethod(c, s), now);
  return was;
}

__attribute__((constructor)) static void begin(void) {
  unsetenv("DYLD_INSERT_LIBRARIES"); // what it starts (agents, their commands) is none of ours
  const char *show = getenv("PYLON_TEST_SHOW"), *node = getenv("ELECTRON_RUN_AS_NODE");
  if ((show && !strcmp(show, "1")) || node) return;
  Class W = NSWindow.class, A = NSApplication.class;
  static void (*alpha)(id, SEL, CGFloat), (*mouse)(id, SEL, BOOL), (*order)(id, SEL, NSInteger, NSInteger), (*front)(id, SEL);
  alpha = (void *)swap(W, @selector(setAlphaValue:), ^(NSWindow *w, CGFloat a) { alpha(w, @selector(setAlphaValue:), 0); });
  mouse = (void *)swap(W, @selector(setIgnoresMouseEvents:), ^(NSWindow *w, BOOL b) { mouse(w, @selector(setIgnoresMouseEvents:), YES); });
  void (^gone)(NSWindow *) = ^(NSWindow *w) { alpha(w, @selector(setAlphaValue:), 0); mouse(w, @selector(setIgnoresMouseEvents:), YES); };
  order = (void *)swap(W, @selector(orderWindow:relativeTo:), ^(NSWindow *w, NSInteger how, NSInteger to) { gone(w); order(w, @selector(orderWindow:relativeTo:), how, to); });
  front = (void *)swap(W, @selector(orderFrontRegardless), ^(NSWindow *w) { gone(w); front(w, @selector(orderFrontRegardless)); });
  swap(W, @selector(makeKeyAndOrderFront:), ^(NSWindow *w, id s) { [w orderFrontRegardless]; });
  swap(W, @selector(toggleFullScreen:), ^(NSWindow *w, id s) {}); // (a space of its own, and the Mac goes there)
  // A menu waits for a click, and takes the Mac's next one: it's closed before it opens.
  swap(NSMenu.class, @selector(popUpMenuPositioningItem:atLocation:inView:), ^BOOL(NSMenu *m, id i, NSPoint p, id v) { return NO; });
  swap(NSPopUpButtonCell.class, @selector(performClickWithFrame:inView:), ^(id c, NSRect r, id v) {});
  // What waits for an answer before anything else goes on gets it: no.
  swap(A, @selector(runModalForWindow:), ^NSModalResponse(id a, NSWindow *w) { return NSModalResponseCancel; });
  swap(A, @selector(activateIgnoringOtherApps:), ^(id a, BOOL b) {});
  swap(A, NSSelectorFromString(@"activate"), ^(id a) {});
  swap(A, @selector(unhide:), ^(NSApplication *a, id s) { [a unhideWithoutActivation]; });
  swap(NSRunningApplication.class, @selector(activateWithOptions:), ^BOOL(id a, NSUInteger o) { return NO; });
  swap(A, @selector(requestUserAttention:), ^NSInteger(id a, NSUInteger t) { return 0; });
}
