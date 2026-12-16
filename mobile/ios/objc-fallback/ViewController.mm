#import "ViewController.h"
#import "TavernManager.h"
#import "WebPageViewController.h"
#import <WebKit/WebKit.h>

@interface ViewController () <WKScriptMessageHandler>
@property (nonatomic, strong) WKWebView *webView;
@end

@implementation ViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    UIColor *bg = [UIColor colorWithRed:0x12/255.0 green:0x0c/255.0 blue:0x08/255.0 alpha:1];
    self.view.backgroundColor = bg;

    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    [ucc addScriptMessageHandler:self name:@"tavern"];
    config.userContentController = ucc;
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;

    self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.webView.translatesAutoresizingMaskIntoConstraints = NO;
    self.webView.backgroundColor = bg;
    self.webView.opaque = NO;
    self.webView.scrollView.backgroundColor = bg;
    [self.view addSubview:self.webView];
    [NSLayoutConstraint activateConstraints:@[
        [self.webView.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor],
        [self.webView.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
        [self.webView.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [self.webView.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor]
    ]];

    NSString *www = [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"www/index.html"];
    NSURL *url = [NSURL fileURLWithPath:www];
    if ([[NSFileManager defaultManager] fileExistsAtPath:www]) {
        [self.webView loadFileURL:url allowingReadAccessToURL:[url URLByDeletingLastPathComponent]];
    } else {
        [self.webView loadHTMLString:@"<h1 style='color:#e5b65b;background:#120c08'>www/index.html 未找到</h1>" baseURL:nil];
    }
}

- (UIStatusBarStyle)preferredStatusBarStyle { return UIStatusBarStyleLightContent; }

- (void)userContentController:(WKUserContentController *)userContentController didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.name isEqualToString:@"tavern"]) return;
    NSDictionary *body = [message.body isKindOfClass:[NSDictionary class]] ? message.body : @{};
    NSString *method = [body[@"method"] isKindOfClass:[NSString class]] ? body[@"method"] : @"";
    NSDictionary *payload = [body[@"payload"] isKindOfClass:[NSDictionary class]] ? body[@"payload"] : @{};
    id msgId = body[@"id"] ?: @0;

    if ([method isEqualToString:@"getStatus"]) {
        [self respond:msgId body:@{@"ok": @YES, @"state": [[TavernManager shared] statusDict]}];
    } else if ([method isEqualToString:@"startTavern"]) {
        [self respond:msgId body:@{@"ok": @YES, @"state": [[TavernManager shared] start]}];
    } else if ([method isEqualToString:@"openTavernBrowser"]) {
        NSDictionary *st = [[TavernManager shared] statusDict];
        if (![st[@"ready"] boolValue]) { [self respond:msgId body:@{@"ok": @NO, @"error": @"SillyTavern 尚未就绪，请先启动并等待完成"}]; return; }
        NSURL *u = [NSURL URLWithString:[TavernManager shared].localUrl];
        dispatch_async(dispatch_get_main_queue(), ^{ [[UIApplication sharedApplication] openURL:u options:@{} completionHandler:nil]; });
        [self respond:msgId body:@{@"ok": @YES}];
    } else if ([method isEqualToString:@"openTavernInApp"]) {
        NSDictionary *st = [[TavernManager shared] statusDict];
        if (![st[@"ready"] boolValue]) { [self respond:msgId body:@{@"ok": @NO, @"error": @"SillyTavern 尚未就绪，请先启动并等待完成"}]; return; }
        [self openInApp:[TavernManager shared].localUrl];
        [self respond:msgId body:@{@"ok": @YES}];
    } else if ([method isEqualToString:@"openPixelTavern"] || [method isEqualToString:@"openUrl"]) {
        NSString *u = [method isEqualToString:@"openPixelTavern"] ? @"https://chat.xstavern.com/" : ([payload[@"url"] isKindOfClass:[NSString class]] ? payload[@"url"] : @"https://chat.xstavern.com/");
        NSString *mode = [payload[@"mode"] isKindOfClass:[NSString class]] ? payload[@"mode"] : @"inapp";
        if ([mode isEqualToString:@"external"]) {
            NSURL *url = [NSURL URLWithString:u];
            if (url) dispatch_async(dispatch_get_main_queue(), ^{ [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:nil]; });
        } else {
            [self openInApp:u];
        }
        [self respond:msgId body:@{@"ok": @YES}];
    } else if ([method isEqualToString:@"configureApi"]) {
        NSString *base = [payload[@"baseUrl"] isKindOfClass:[NSString class]] ? payload[@"baseUrl"] : @"";
        NSString *key = [payload[@"apiKey"] isKindOfClass:[NSString class]] ? payload[@"apiKey"] : @"";
        NSString *model = [payload[@"model"] isKindOfClass:[NSString class]] ? payload[@"model"] : @"";
        NSDictionary *res = [[TavernManager shared] configureApiWithBaseUrl:base apiKey:key model:model];
        [self respond:msgId body:res];
    } else if ([method isEqualToString:@"exitApp"]) {
        [self respond:msgId body:@{@"ok": @YES}];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.25 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ exit(0); });
    } else {
        [self respond:msgId body:@{@"ok": @NO, @"error": [NSString stringWithFormat:@"未知方法: %@", method]}];
    }
}

- (void)openInApp:(NSString *)urlString {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSURL *url = [NSURL URLWithString:urlString];
        if (!url) return;
        WebPageViewController *page = [[WebPageViewController alloc] initWithURL:url];
        UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:page];
        nav.modalPresentationStyle = UIModalPresentationFullScreen;
        [self presentViewController:nav animated:YES completion:nil];
    });
}

- (void)respond:(id)msgId body:(NSDictionary *)body {
    NSData *data = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
    if (!data) return;
    NSString *jsonStr = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (!jsonStr) return;
    NSData *arrData = [NSJSONSerialization dataWithJSONObject:@[jsonStr] options:0 error:nil];
    NSString *arrStr = [[NSString alloc] initWithData:arrData encoding:NSUTF8StringEncoding];
    NSString *literal = arrStr.length >= 2 ? [arrStr substringWithRange:NSMakeRange(1, arrStr.length - 2)] : @"\"\"";
    NSString *js = [NSString stringWithFormat:@"window.__nativeResolve(%@, %@)", msgId, literal];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self.webView evaluateJavaScript:js completionHandler:nil];
    });
}
@end
