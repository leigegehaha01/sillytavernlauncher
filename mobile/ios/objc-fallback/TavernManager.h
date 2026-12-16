#import <Foundation/Foundation.h>
NS_ASSUME_NONNULL_BEGIN
@interface TavernManager : NSObject
+ (instancetype)shared;
@property (nonatomic, readonly) NSString *localUrl;
@property (nonatomic, readonly) NSString *dataDirPath;
- (NSDictionary *)statusDict;
- (NSDictionary *)start;
- (NSDictionary *)configureApiWithBaseUrl:(NSString *)baseUrl apiKey:(NSString *)apiKey model:(NSString *)model;
@end
NS_ASSUME_NONNULL_END
