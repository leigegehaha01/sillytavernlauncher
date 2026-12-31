#include <jni.h>
#include <node.h>
#include <android/log.h>
#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#define LOG_TAG "TavernNode"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

extern "C" JNIEXPORT jint JNICALL
Java_com_tavern_launcher_mobile_NativeNode_startNode(
        JNIEnv* env,
        jclass /* clazz */,
        jobjectArray jargs,
        jstring jworkDir,
        jstring jlogPath) {
    const char* work_dir = env->GetStringUTFChars(jworkDir, nullptr);
    const char* log_path = env->GetStringUTFChars(jlogPath, nullptr);

    if (work_dir != nullptr && work_dir[0] != '\0') {
        if (chdir(work_dir) != 0) {
            LOGE("chdir failed");
        }
    }

    if (log_path != nullptr && log_path[0] != '\0') {
        FILE* fp = fopen(log_path, "a");
        if (fp != nullptr) {
            dup2(fileno(fp), STDOUT_FILENO);
            dup2(fileno(fp), STDERR_FILENO);
            setvbuf(stdout, nullptr, _IONBF, 0);
            setvbuf(stderr, nullptr, _IONBF, 0);
        }
    }

    jsize argc = env->GetArrayLength(jargs);
    std::vector<std::string> args;
    args.reserve(static_cast<size_t>(argc));
    for (jsize i = 0; i < argc; i++) {
        jstring js = static_cast<jstring>(env->GetObjectArrayElement(jargs, i));
        const char* c = js ? env->GetStringUTFChars(js, nullptr) : nullptr;
        args.emplace_back(c ? c : "");
        if (js && c) env->ReleaseStringUTFChars(js, c);
        if (js) env->DeleteLocalRef(js);
    }

    // libuv calculates the process-title capacity from argv[0] to the end of
    // argv[argc-1]. Supply one writable buffer, as on a normal process launch.
    size_t bytes = 0;
    for (const auto& arg : args) bytes += arg.size() + 1;
    std::vector<char> storage(bytes);
    std::vector<char*> argv;
    argv.reserve(static_cast<size_t>(argc) + 1);
    char* cursor = storage.data();
    for (const auto& arg : args) {
        argv.push_back(cursor);
        std::memcpy(cursor, arg.c_str(), arg.size() + 1);
        cursor += arg.size() + 1;
    }
    argv.push_back(nullptr);

    LOGI("Starting Node.js runtime with %d args, cwd=%s", (int)args.size(), work_dir ? work_dir : "");
    int exit_code = node::Start(static_cast<int>(args.size()), argv.data());
    LOGI("Node.js runtime exited with code %d", exit_code);

    if (work_dir) env->ReleaseStringUTFChars(jworkDir, work_dir);
    if (log_path) env->ReleaseStringUTFChars(jlogPath, log_path);
    return exit_code;
}
