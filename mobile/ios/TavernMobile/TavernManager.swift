import Foundation
import UIKit

final class TavernManager {
    static let shared = TavernManager()
    static let port = 11451
    static let stDirName = "sillytavern-1.19.1"

    private let lock = NSLock()
    private let fileManager = FileManager.default

    var extracting = false
    var starting = false
    var running = false
    var ready = false
    var progress = 0
    var progressText = ""
    var error: String? = nil

    private var rootDir: URL {
        fileManager.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("TavernMobile", isDirectory: true)
    }
    var stDir: URL { rootDir.appendingPathComponent(Self.stDirName, isDirectory: true) }
    var dataDir: URL { rootDir.appendingPathComponent("st_data", isDirectory: true) }
    var configFile: URL { dataDir.appendingPathComponent("config.yaml") }
    var logFile: URL { rootDir.appendingPathComponent("logs/st-node.log") }

    private init() {
        do {
            try fileManager.createDirectory(at: rootDir.appendingPathComponent("logs", isDirectory: true), withIntermediateDirectories: true)
            try fileManager.createDirectory(at: dataDir, withIntermediateDirectories: true)
        } catch {
            NSLog("[TavernManager] init dirs error: \(error)")
        }
    }

    var localUrl: String { "http://127.0.0.1:\(Self.port)/" }

    func statusDict() -> [String: Any] {
        lock.lock(); defer { lock.unlock() }
        return [
            "platform": "ios",
            "extracting": extracting,
            "starting": starting,
            "running": running,
            "ready": ready,
            "busy": extracting || starting,
            "progress": progress,
            "progressText": progressText,
            "error": error ?? "",
            "port": Self.port,
            "dataDir": dataDir.path,
            "logTail": readLogTail(3500)
        ]
    }

    private func readLogTail(_ maxBytes: Int) -> String {
        guard let fh = try? FileHandle(forReadingFrom: logFile) else { return "" }
        defer { try? fh.close() }
        do {
            let len = try fh.seekToEnd()
            let readLen = UInt64(min(UInt64(maxBytes), len))
            try fh.seek(toOffset: len - readLen)
            let data = try fh.read(upToCount: Int(readLen)) ?? Data()
            return String(data: data, encoding: .utf8) ?? ""
        } catch { return "" }
    }

    private func isExtracted() -> Bool {
        fileManager.fileExists(atPath: stDir.appendingPathComponent("server.js").path)
            && fileManager.fileExists(atPath: stDir.appendingPathComponent("package.json").path)
            && fileManager.fileExists(atPath: stDir.appendingPathComponent("node_modules").path)
    }

    private func bundledSillyTavern() -> URL? {
        if let url = Bundle.main.url(forResource: "SillyTavern", withExtension: nil) { return url }
        if let res = Bundle.main.resourceURL {
            let u = res.appendingPathComponent("SillyTavern")
            if fileManager.fileExists(atPath: u.path) { return u }
        }
        return nil
    }

    private func prepareResources() throws {
        if !isExtracted() {
            guard let src = bundledSillyTavern() else {
                throw NSError(domain: "TavernMobile", code: 1, userInfo: [NSLocalizedDescriptionKey: "安装包内未找到内置 SillyTavern 资源"])
            }
            let tmp = rootDir.appendingPathComponent("st_extract_tmp", isDirectory: true)
            try? fileManager.removeItem(at: tmp)
            let allFiles = fileManager.enumerator(at: src, includingPropertiesForKeys: [.isDirectoryKey])
            let total = max(1, (allFiles?.allObjects.count ?? 100))
            _ = total
            try fileManager.copyItem(at: src, to: tmp)
            if fileManager.fileExists(atPath: stDir.path) {
                try? fileManager.removeItem(at: stDir)
            }
            try fileManager.moveItem(at: tmp, to: stDir)
        }
        if !fileManager.fileExists(atPath: dataDir.path) {
            try fileManager.createDirectory(at: dataDir, withIntermediateDirectories: true)
        }
        if !fileManager.fileExists(atPath: configFile.path) {
            if let cfg = Bundle.main.url(forResource: "st_config", withExtension: "yaml") {
                try fileManager.copyItem(at: cfg, to: configFile)
            } else {
                let fallback = "dataRoot: ./\nlisten: false\nport: 11451\nbrowserLaunch:\n  enabled: false\n"
                try fallback.write(to: configFile, atomically: true, encoding: .utf8)
            }
        }
        try fileManager.createDirectory(at: rootDir.appendingPathComponent("logs", isDirectory: true), withIntermediateDirectories: true)
    }

    func start() -> [String: Any] {
        lock.lock()
        if extracting || starting || ready {
            lock.unlock()
            return statusDict()
        }
        error = nil
        extracting = true
        progress = 0
        progressText = "正在解压 SillyTavern 资源… 0%"
        lock.unlock()

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            do {
                try self.prepareResources()
            } catch {
                self.lock.lock()
                self.extracting = false
                self.progress = 0
                self.error = "准备资源失败：\(error.localizedDescription)"
                self.lock.unlock()
                return
            }
            self.lock.lock()
            self.extracting = false
            self.progress = 100
            self.progressText = "资源准备完成"
            self.starting = true
            self.running = true
            self.ready = false
            self.progress = 0
            self.progressText = "正在启动 SillyTavern（首次需要编译前端，约 20–60 秒）…"
            self.lock.unlock()

            try? "=== Tavern Mobile iOS start \(Date()) ===\n".write(to: self.logFile, atomically: true, encoding: .utf8)

            let stPath = self.stDir.path
            let dataPath = self.dataDir.path
            let cfgPath = self.configFile.path
            let logPath = self.logFile.path
            let args = ["node", self.stDir.appendingPathComponent("server.js").path, "--dataRoot", dataPath, "--configPath", cfgPath]

            DispatchQueue.global(qos: .userInitiated).async {
                var cArgs: [UnsafeMutablePointer<CChar>?] = args.map { strdup($0) }
                let code: Int32 = cArgs.withUnsafeMutableBufferPointer { buf in
                    tavern_start_node(Int32(args.count), buf.baseAddress, stPath, logPath)
                }
                for p in cArgs { if let p = p { free(p) } }
                self.lock.lock()
                self.running = false
                self.starting = false
                self.ready = false
                if self.error == nil {
                    self.error = "SillyTavern 进程已退出（退出码 \(code)），请查看日志"
                }
                self.lock.unlock()
            }

            let deadline = Date().addingTimeInterval(240)
            while Date() < deadline {
                if self.checkHttpReady() {
                    self.lock.lock()
                    self.ready = true
                    self.running = true
                    self.starting = false
                    self.progress = 100
                    self.progressText = "SillyTavern 已就绪"
                    self.error = nil
                    self.lock.unlock()
                    return
                }
                self.lock.lock()
                let failed = self.error != nil || (!self.running && !self.starting)
                self.lock.unlock()
                if failed { return }
                Thread.sleep(forTimeInterval: 0.7)
            }
            self.lock.lock()
            if !self.ready {
                self.starting = false
                if self.error == nil { self.error = "启动 SillyTavern 超时（240 秒），请查看日志" }
            }
            self.lock.unlock()
        }
        return statusDict()
    }

    private func checkHttpReady() -> Bool {
        guard let url = URL(string: localUrl) else { return false }
        var req = URLRequest(url: url)
        req.timeoutInterval = 1.5
        req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        let sem = DispatchSemaphore(value: 0)
        var ok = false
        URLSession.shared.dataTask(with: req) { _, resp, _ in
            if let http = resp as? HTTPURLResponse, (200..<400).contains(http.statusCode) { ok = true }
            sem.signal()
        }.resume()
        _ = sem.wait(timeout: .now() + 2.0)
        return ok
    }

    func configureApi(baseUrl: String, apiKey: String, model: String) -> [String: Any] {
        do {
            let baseTrim = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
            let key = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            let mdl = model.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "deepseek-tavern-v2-pro-ooc" : model.trimmingCharacters(in: .whitespacesAndNewlines)
            if baseTrim.isEmpty || key.isEmpty { throw NSError(domain: "TavernMobile", code: 2, userInfo: [NSLocalizedDescriptionKey: "请填写 API 地址和 API Key"]) }
            var base = baseTrim
            while base.hasSuffix("/") { base.removeLast() }

            let userDir = dataDir.appendingPathComponent("default-user", isDirectory: true)
            let settingsFile = userDir.appendingPathComponent("settings.json")
            if !fileManager.fileExists(atPath: settingsFile.path) {
                throw NSError(domain: "TavernMobile", code: 3, userInfo: [NSLocalizedDescriptionKey: "SillyTavern 尚未初始化：请先启动一次 SillyTavern，待就绪后再保存 API"])
            }
            var settings = try jsonObject(settingsFile)
            var oai = settings["oai_settings"] as? [String: Any] ?? [:]
            oai["chat_completion_source"] = "custom"
            oai["custom_url"] = base
            oai["custom_model"] = mdl
            oai["reverse_proxy"] = ""
            oai["proxy_password"] = ""
            oai["openai_max_context"] = 1000000
            oai["openai_max_tokens"] = 20000
            oai["max_context_unlocked"] = true
            settings["oai_settings"] = oai
            var power = settings["power_user"] as? [String: Any] ?? [:]
            power["auto_connect"] = true
            settings["power_user"] = power
            settings["main_api"] = "openai"

            let secretsFile = userDir.appendingPathComponent("secrets.json")
            let existed = fileManager.fileExists(atPath: secretsFile.path)
            let saved = existed ? try jsonObject(secretsFile) : [:]
            var secrets = saved
            guard var keys = (secrets["api_key_custom"] ?? []) as? [[String: Any]] else {
                throw NSError(domain: "TavernMobile", code: 4, userInfo: [NSLocalizedDescriptionKey: "自定义 API 密钥格式异常，原配置已保留"])
            }
            let match = keys.firstIndex { ($0["value"] as? String) == key }
            for i in keys.indices { keys[i]["active"] = (i == match) }
            if match == nil {
                keys.append(["id": UUID().uuidString, "value": key, "label": "酒馆启动器移动版", "active": true])
            }
            secrets["api_key_custom"] = keys
            try writeJson(secretsFile, secrets)
            do {
                try writeJson(settingsFile, settings)
            } catch {
                if existed { try writeJson(secretsFile, saved) }
                else { try fileManager.removeItem(at: secretsFile) }
                throw error
            }

            let presetDir = userDir.appendingPathComponent("OpenAI Settings", isDirectory: true)
            if let files = try? fileManager.contentsOfDirectory(at: presetDir, includingPropertiesForKeys: nil) {
                for f in files where f.pathExtension.lowercased() == "json" {
                    if var p = try? jsonObject(f) {
                        p["openai_max_context"] = 1000000
                        p["openai_max_tokens"] = 20000
                        p["max_context_unlocked"] = true
                        try? writeJson(f, p)
                    }
                }
            }

            return ["ok": true, "message": "已写入本地 SillyTavern：OpenAI 兼容（\(mdl)），上下文 1M / 最大回复 2w。重启或刷新 SillyTavern 页面后生效。"]
        } catch {
            return ["ok": false, "error": error.localizedDescription]
        }
    }

    private func jsonObject(_ url: URL) throws -> [String: Any] {
        let data = try Data(contentsOf: url)
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw NSError(domain: "TavernMobile", code: 4, userInfo: [NSLocalizedDescriptionKey: "JSON 解析失败"])
        }
        return obj
    }

    private func writeJson(_ url: URL, _ obj: [String: Any]) throws {
        let data = try JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys])
        try data.write(to: url, options: .atomic)
    }
}
