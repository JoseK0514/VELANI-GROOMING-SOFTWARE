import Foundation

/// The pages anyone can read on the web without signing in.
enum PublicPage: String, CaseIterable, Sendable {
    case help
    case privacy
    case terms

    static let site = URL(string: "https://app.velanigroom.com")!

    /// It opens in the language the app is shown in.
    func address(in language: AppLanguage = .current) -> URL {
        Self.site
            .appending(path: rawValue)
            .appending(queryItems: [URLQueryItem(name: "lang", value: language.rawValue)])
    }

    var title: String {
        switch self {
        case .help: String(localized: "Help")
        case .privacy: String(localized: "Privacy")
        case .terms: String(localized: "Terms")
        }
    }
}
