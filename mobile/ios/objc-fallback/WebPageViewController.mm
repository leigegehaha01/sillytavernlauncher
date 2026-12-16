#import "WebPageViewController.h"
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

@interface WebPageViewController () <WKNavigationDelegate, WKUIDelegate, UIDocumentPickerDelegate>
@property (nonatomic, strong) NSURL *url;
@property (nonatomic, strong) WKWebView *webView;
@property (nonatomic, copy, nullable) void (^filePickerCompletion)(NSArray<NSURL *> * _Nullable);
@end

@implementation WebPageViewController

- (instancetype)initWithURL:(NSURL *)url {
    self = [super initWithNibName:nil bundle:nil];
    if (self) _url = url;
    return self;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0x12/255.0 green:0x0c/255.0 blue:0x08/255.0 alpha:1];
    self.navigationItem.leftBarButtonItem = [[UIBarButtonItem alloc] initWithTitle:@"关闭" style:UIBarButtonItemStyleDone target:self action:@selector(closeTapped)];
    self.navigationItem.title = self.url.host ?: @"页面";

    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    self.webView = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.webView.translatesAutoresizingMaskIntoConstraints = NO;
    self.webView.navigationDelegate = self;
    self.webView.UIDelegate = self;
    self.webView.backgroundColor = [UIColor colorWithRed:0x12/255.0 green:0x0c/255.0 blue:0x08/255.0 alpha:1];
    self.webView.opaque = NO;
    self.webView.scrollView.backgroundColor = self.webView.backgroundColor;
    [self.view addSubview:self.webView];
    [NSLayoutConstraint activateConstraints:@[
        [self.webView.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor],
        [self.webView.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
        [self.webView.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [self.webView.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor]
    ]];
    [self.webView loadRequest:[NSURLRequest requestWithURL:self.url]];
}

- (void)closeTapped { [self dismissViewControllerAnimated:YES completion:nil]; }

- (void)webView:(WKWebView *)webView runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> * _Nullable))completionHandler {
    self.filePickerCompletion = completionHandler;
    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeItem] asCopy:YES];
    id paramsObj = (id)parameters;
    BOOL multi = NO;
    if ([paramsObj respondsToSelector:NSSelectorFromString(@"allowsMultipleSelection")]) {
        multi = [[paramsObj valueForKey:@"allowsMultipleSelection"] boolValue];
    }
    picker.allowsMultipleSelection = multi;
    picker.delegate = self;
    [self presentViewController:picker animated:YES completion:nil];
}

- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    if (self.filePickerCompletion) { self.filePickerCompletion(urls); self.filePickerCompletion = nil; }
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    if (self.filePickerCompletion) { self.filePickerCompletion(nil); self.filePickerCompletion = nil; }
}
- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)configuration forNavigationAction:(WKNavigationAction *)navigationAction windowFeatures:(WKWindowFeatures *)windowFeatures {
    if (!navigationAction.targetFrame && navigationAction.request.URL) {
        [webView loadRequest:navigationAction.request];
    }
    return nil;
}
@end
