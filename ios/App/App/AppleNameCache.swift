import CryptoKit
import Foundation
import Security

/// A first-authorization name is kept locally in case the token exchange must be retried.
enum AppleNameCache {
    static func resolve(name: String?, userID: String) throws -> String? {
        guard !userID.isEmpty else { throw CacheError.invalidUser }
        let account = SHA256.hash(data: Data(userID.utf8)).map { String(format: "%02x", $0) }.joined()
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.pinkwheelpk.apple-name",
            kSecAttrAccount as String: account
        ]
        if let name, !name.isEmpty {
            let data = Data(name.utf8)
            let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
            if status == errSecItemNotFound {
                var item = query
                item[kSecValueData as String] = data
                item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
                guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw CacheError.keychain }
            } else if status != errSecSuccess { throw CacheError.keychain }
            return name
        }
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw CacheError.keychain }
        return String(data: data, encoding: .utf8)
    }

    enum CacheError: Error { case invalidUser, keychain }
}
