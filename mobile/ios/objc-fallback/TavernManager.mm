#import "TavernManager.h"
#import "NodeRunner.h"
#import <UIKit/UIKit.h>
#include <pthread.h>
#include <vector>
#include <string>
#include <cstdlib>

static const int kPort = 11451;

@interface TavernManager ()
@property (nonatomic, strong) NSLock *lock;
@property (nonatomic, strong) NSFileManager *fm;
@property (nonatomic, assign) BOOL extracting;
@property (nonatomic, assign) BOOL starting;
@property (nonatomic, assign) BOOL running;
@property (nonatomic, assign) BOOL ready;
@property (nonatomic, assign) NSInteger progress;
@property (nonatomic, copy) NSString *progressText;
@property (nonatomic, copy, nullable) NSString *lastError;
@property (nonatomic, copy) NSString *rootPath;
@property (nonatomic, copy) NSString *stPath;
@property (nonatomic, copy) NSString *dataPath;
@property (nonatomic, copy) NSString *configPath;
@property (nonatomic, copy) NSString *logPath;
@end

@implementation TavernManager

+ (instancetype)shared {
    static TavernManager *inst = nil;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ inst = [[TavernManager alloc] init]; });
    return inst;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _lock = [[NSLock alloc] init];
        _fm = [NSFileManager defaultManager];
        NSArray *docs = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES);
        _rootPath = [docs.firstObject stringByAppendingPathComponent:@"TavernMobile"];
        _stPath = [_rootPath stringByAppendingPathComponent:@"sillytavern-1.19.1"];
        _dataPath = [_rootPath stringByAppendingPathComponent:@"st_data"];
        _configPath = [_dataPath stringByAppendingPathComponent:@"config.yaml"];
        _logPath = [_rootPath stringByAppendingPathComponent:@"logs/st-node.log"];
        _progressText = @"";
        [_fm createDirectoryAtPath:[_rootPath stringByAppendingPathComponent:@"logs"] withIntermediateDirectories:YES attributes:nil error:nil];
        [_fm createDirectoryAtPath:_dataPath withIntermediateDirectories:YES attributes:nil error:nil];
    }
    return self;
}

- (NSString *)localUrl { return [NSString stringWithFormat:@"http://127.0.0.1:%d/", kPort]; }
- (NSString *)dataDirPath { return _dataPath; }

- (NSString *)readLogTail:(NSUInteger)maxBytes {
    NSFileHandle *fh = [NSFileHandle fileHandleForReadingAtPath:_logPath];
    if (!fh) return @"";
    @try {
        unsigned long long len = [fh seekToEndOfFile];
        unsigned long long readLen = MIN((unsigned long long)maxBytes, len);
        [fh seekToFileOffset:len - readLen];
        NSData *d = [fh readDataOfLength:(NSUInteger)readLen];
        [fh closeFile];
        NSString *s = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
        return s ?: @"";
    } @catch (NSException *e) { return @""; }
}

- (NSDictionary *)statusDict {
    [self.lock lock];
    NSMutableDictionary *d = [NSMutableDictionary dictionary];
    d[@"platform"] = @"ios";
    d[@"extracting"] = @(self.extracting);
    d[@"starting"] = @(self.starting);
    d[@"running"] = @(self.running);
    d[@"ready"] = @(self.ready);
    d[@"busy"] = @(self.extracting || self.starting);
    d[@"progress"] = @(self.progress);
    d[@"progressText"] = self.progressText ?: @"";
    d[@"error"] = self.lastError ?: @"";
    d[@"port"] = @(kPort);
    d[@"dataDir"] = self.dataPath;
    [self.lock unlock];
    d[@"logTail"] = [self readLogTail:3500];
    return d;
}

- (BOOL)isExtracted {
    return [_fm fileExistsAtPath:[_stPath stringByAppendingPathComponent:@"server.js"]]
        && [_fm fileExistsAtPath:[_stPath stringByAppendingPathComponent:@"package.json"]]
        && [_fm fileExistsAtPath:[_stPath stringByAppendingPathComponent:@"node_modules"]];
}

- (NSString *)bundledSillyTavern {
    NSString *p = [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"SillyTavern"];
    if ([_fm fileExistsAtPath:p]) return p;
    p = [[NSBundle mainBundle].bundlePath stringByAppendingPathComponent:@"SillyTavern"];
    if ([_fm fileExistsAtPath:p]) return p;
    return nil;
}

- (BOOL)prepareResources:(NSError **)err {
    if (![self isExtracted]) {
        NSString *src = [self bundledSillyTavern];
        if (!src) {
            if (err) *err = [NSError errorWithDomain:@"TavernMobile" code:1 userInfo:@{NSLocalizedDescriptionKey: @"安装包内未找到内置 SillyTavern 资源"}];
            return NO;
        }
        NSString *tmp = [_rootPath stringByAppendingPathComponent:@"st_extract_tmp"];
        [_fm removeItemAtPath:tmp error:nil];
        if (![_fm copyItemAtPath:src toPath:tmp error:err]) return NO;
        if ([_fm fileExistsAtPath:_stPath]) [_fm removeItemAtPath:_stPath error:nil];
        if (![_fm moveItemAtPath:tmp toPath:_stPath error:err]) return NO;
    }
    [_fm createDirectoryAtPath:_dataPath withIntermediateDirectories:YES attributes:nil error:nil];
    if (![_fm fileExistsAtPath:_configPath]) {
        NSString *cfg = [[NSBundle mainBundle].resourcePath stringByAppendingPathComponent:@"st_config.yaml"];
        if ([_fm fileExistsAtPath:cfg]) {
            [_fm copyItemAtPath:cfg toPath:_configPath error:nil];
        } else {
            NSString *fallback = @"dataRoot: ./\nlisten: false\nport: 11451\nbrowserLaunch:\n  enabled: false\n";
            [fallback writeToFile:_configPath atomically:YES encoding:NSUTF8StringEncoding error:nil];
        }
    }
    [_fm createDirectoryAtPath:[_rootPath stringByAppendingPathComponent:@"logs"] withIntermediateDirectories:YES attributes:nil error:nil];
    return YES;
}

- (BOOL)checkHttpReady {
    NSURL *url = [NSURL URLWithString:self.localUrl];
    if (!url) return NO;
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url cachePolicy:NSURLRequestReloadIgnoringLocalAndRemoteCacheData timeoutInterval:1.5];
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    __block BOOL ok = NO;
    NSURLSessionDataTask *task = [[NSURLSession sharedSession] dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *resp, NSError *e) {
        if ([resp isKindOfClass:[NSHTTPURLResponse class]]) {
            NSInteger code = ((NSHTTPURLResponse *)resp).statusCode;
            if (code >= 200 && code < 400) ok = YES;
        }
        dispatch_semaphore_signal(sem);
    }];
    [task resume];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2.0 * NSEC_PER_SEC)));
    return ok;
}

struct NodeThreadArgs {
    std::vector<std::string> args;
    std::string stPath;
    std::string logPath;
};

static void *nodeThreadMain(void *p) {
    NodeThreadArgs *a = (NodeThreadArgs *)p;
    std::vector<char *> cargs;
    for (auto &s : a->args) cargs.push_back(strdup(s.c_str()));
    int code = tavern_start_node((int)a->args.size(), cargs.data(), a->stPath.c_str(), a->logPath.c_str());
    for (auto *c : cargs) free(c);
    TavernManager *m = [TavernManager shared];
    [m.lock lock];
    m.running = NO; m.starting = NO; m.ready = NO;
    if (!m.lastError) m.lastError = [NSString stringWithFormat:@"SillyTavern 进程已退出（退出码 %d），请查看日志", code];
    [m.lock unlock];
    delete a;
    return nullptr;
}

- (NSDictionary *)start {
    [self.lock lock];
    if (self.extracting || self.starting || self.ready) {
        [self.lock unlock];
        return [self statusDict];
    }
    self.lastError = nil;
    self.extracting = YES;
    self.progress = 0;
    self.progressText = @"正在解压 SillyTavern 资源… 0%";
    [self.lock unlock];

    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSError *err = nil;
        BOOL ok = [self prepareResources:&err];
        if (!ok) {
            [self.lock lock];
            self.extracting = NO; self.progress = 0;
            self.lastError = [NSString stringWithFormat:@"准备资源失败：%@", err.localizedDescription ?: @"未知错误"];
            [self.lock unlock];
            return;
        }
        [self.lock lock];
        self.extracting = NO; self.progress = 100; self.progressText = @"资源准备完成";
        self.starting = YES; self.running = YES; self.ready = NO;
        self.progress = 0;
        self.progressText = @"正在启动 SillyTavern（首次需要编译前端，约 20–60 秒）…";
        [self.lock unlock];

        NSString *header = [NSString stringWithFormat:@"=== Tavern Mobile iOS start %@ ===\n", [NSDate date]];
        [header writeToFile:self.logPath atomically:YES encoding:NSUTF8StringEncoding error:nil];

        NodeThreadArgs *targs = new NodeThreadArgs();
        targs->args = { "node", [self.stPath stringByAppendingPathComponent:@"server.js"].UTF8String, "--dataRoot", self.dataPath.UTF8String, "--configPath", self.configPath.UTF8String };
        targs->stPath = self.stPath.UTF8String;
        targs->logPath = self.logPath.UTF8String;
        pthread_t tid;
        pthread_attr_t attr;
        pthread_attr_init(&attr);
        pthread_attr_setstacksize(&attr, 32 * 1024 * 1024);
        pthread_create(&tid, &attr, nodeThreadMain, targs);
        pthread_detach(tid);
        pthread_attr_destroy(&attr);

        NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:240];
        while ([[NSDate date] compare:deadline] == NSOrderedAscending) {
            if ([self checkHttpReady]) {
                [self.lock lock];
                self.ready = YES; self.running = YES; self.starting = NO;
                self.progress = 100; self.progressText = @"SillyTavern 已就绪";
                self.lastError = nil;
                [self.lock unlock];
                return;
            }
            [self.lock lock];
            BOOL failed = (self.lastError != nil) || (!self.running && !self.starting);
            [self.lock unlock];
            if (failed) return;
            [NSThread sleepForTimeInterval:0.7];
        }
        [self.lock lock];
        if (!self.ready) {
            self.starting = NO;
            if (!self.lastError) self.lastError = @"启动 SillyTavern 超时（240 秒），请查看日志";
        }
        [self.lock unlock];
    });
    return [self statusDict];
}

static NSMutableDictionary *readJson(NSString *path) {
    NSData *d = [NSData dataWithContentsOfFile:path];
    if (!d) return nil;
    id o = [NSJSONSerialization JSONObjectWithData:d options:NSJSONReadingMutableContainers error:nil];
    return [o isKindOfClass:[NSMutableDictionary class]] ? o : nil;
}
static BOOL writeJson(NSString *path, NSDictionary *obj) {
    NSData *d = [NSJSONSerialization dataWithJSONObject:obj options:NSJSONWritingPrettyPrinted | NSJSONWritingSortedKeys error:nil];
    return d ? [d writeToFile:path atomically:YES] : NO;
}

- (NSDictionary *)configureApiWithBaseUrl:(NSString *)baseUrl apiKey:(NSString *)apiKey model:(NSString *)model {
    NSString *baseTrim = [baseUrl stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSString *key = [apiKey stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    NSString *mdl = [model stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (mdl.length == 0) mdl = @"deepseek-tavern-v2-pro-ooc";
    if (baseTrim.length == 0 || key.length == 0) return @{@"ok": @NO, @"error": @"请填写 API 地址和 API Key"};
    while ([baseTrim hasSuffix:@"/"]) baseTrim = [baseTrim substringToIndex:baseTrim.length - 1];

    NSString *userDir = [_dataPath stringByAppendingPathComponent:@"default-user"];
    NSString *settingsFile = [userDir stringByAppendingPathComponent:@"settings.json"];
    if (![_fm fileExistsAtPath:settingsFile]) return @{@"ok": @NO, @"error": @"SillyTavern 尚未初始化：请先启动一次 SillyTavern，待就绪后再保存 API"};

    NSMutableDictionary *settings = readJson(settingsFile);
    if (!settings) return @{@"ok": @NO, @"error": @"JSON 解析失败"};
    NSMutableDictionary *oai = [settings[@"oai_settings"] isKindOfClass:[NSDictionary class]] ? [settings[@"oai_settings"] mutableCopy] : [NSMutableDictionary dictionary];
    oai[@"chat_completion_source"] = @"custom";
    oai[@"custom_url"] = baseTrim;
    oai[@"custom_model"] = mdl;
    oai[@"reverse_proxy"] = @"";
    oai[@"proxy_password"] = @"";
    oai[@"openai_max_context"] = @1000000;
    oai[@"openai_max_tokens"] = @20000;
    oai[@"max_context_unlocked"] = @YES;
    settings[@"oai_settings"] = oai;
    NSMutableDictionary *power = [settings[@"power_user"] isKindOfClass:[NSDictionary class]] ? [settings[@"power_user"] mutableCopy] : [NSMutableDictionary dictionary];
    power[@"auto_connect"] = @YES;
    settings[@"power_user"] = power;
    settings[@"main_api"] = @"openai";

    NSString *secretsFile = [userDir stringByAppendingPathComponent:@"secrets.json"];
    BOOL existed = [_fm fileExistsAtPath:secretsFile];
    NSDictionary *saved = existed ? readJson(secretsFile) : @{};
    NSArray *previous = saved[@"api_key_custom"] ?: @[];
    NSDictionary *invalid = @{@"ok": @NO, @"error": @"自定义 API 密钥格式异常，原配置已保留"};
    if (!saved || ![previous isKindOfClass:[NSArray class]]) return invalid;
    NSMutableDictionary *secrets = [saved mutableCopy];
    NSMutableArray *keys = [NSMutableArray array];
    BOOL found = NO;
    for (id old in previous) {
        if (![old isKindOfClass:[NSDictionary class]]) return invalid;
        NSMutableDictionary *item = [old mutableCopy];
        BOOL match = !found && [item[@"value"] isEqual:key];
        item[@"active"] = @(match);
        found = found || match;
        [keys addObject:item];
    }
    if (!found) [keys addObject:@{@"id": NSUUID.UUID.UUIDString, @"value": key, @"label": @"酒馆启动器移动版", @"active": @YES}];
    secrets[@"api_key_custom"] = keys;
    if (!writeJson(secretsFile, secrets)) return @{@"ok": @NO, @"error": @"无法保存 API 密钥"};
    if (!writeJson(settingsFile, settings)) {
        if (existed) writeJson(secretsFile, saved);
        else [_fm removeItemAtPath:secretsFile error:nil];
        return @{@"ok": @NO, @"error": @"无法保存酒馆设置"};
    }

    NSString *presetDir = [userDir stringByAppendingPathComponent:@"OpenAI Settings"];
    NSArray *files = [_fm contentsOfDirectoryAtPath:presetDir error:nil];
    for (NSString *name in files) {
        if (![[name.pathExtension lowercaseString] isEqualToString:@"json"]) continue;
        NSString *fp = [presetDir stringByAppendingPathComponent:name];
        NSMutableDictionary *p = readJson(fp);
        if (!p) continue;
        p[@"openai_max_context"] = @1000000;
        p[@"openai_max_tokens"] = @20000;
        p[@"max_context_unlocked"] = @YES;
        writeJson(fp, p);
    }

    return @{@"ok": @YES, @"message": [NSString stringWithFormat:@"已写入本地 SillyTavern：OpenAI 兼容（%@），上下文 1M / 最大回复 2w。重启或刷新 SillyTavern 页面后生效。", mdl]};
}
@end
