#import <Foundation/Foundation.h>
#import <NodeMobile/NodeMobile.h>
#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <string>

extern "C" int tavern_start_node(int argc, char *argv[], const char *workDir, const char *logPath) {
    if (workDir != nullptr && workDir[0] != '\0') {
        if (chdir(workDir) != 0) {
            NSLog(@"[TavernNode] chdir failed: %s", workDir);
        }
    }
    if (logPath != nullptr && logPath[0] != '\0') {
        FILE *fp = fopen(logPath, "a");
        if (fp != nullptr) {
            dup2(fileno(fp), STDOUT_FILENO);
            dup2(fileno(fp), STDERR_FILENO);
            setvbuf(stdout, nullptr, _IONBF, 0);
            setvbuf(stderr, nullptr, _IONBF, 0);
        }
    }
    NSLog(@"[TavernNode] starting Node.js with %d args in %s", argc, workDir ? workDir : "");
    int code = node_start(argc, argv);
    NSLog(@"[TavernNode] Node.js exited with code %d", code);
    return code;
}
