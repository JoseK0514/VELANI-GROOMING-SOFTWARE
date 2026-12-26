import SwiftUI

/// The small photos beside the pets of a list. Each is asked for when its row
/// is seen, a few at a time, through an address that works for five minutes.
/// Neither the address nor the photo is written to the phone's disk.
@MainActor
final class PetFaces {
    /// An address is asked for again a little before it stops working.
    static let goodFor: TimeInterval = 4 * 60
    /// How many photos are on their way at a time, so a long day does not hold up the list.
    static let atOnce = 3
    /// Large enough for the visit's own photo on every screen.
    private static let longestSide = 192

    private let clients: any ClientsAPI
    private let businessId: String
    private let now: () -> Date
    private let read: @Sendable (URL) async -> Data?

    private var addresses: [String: (url: URL, at: Date)] = [:]
    private var pictures: [String: UIImage] = [:]
    private var running = 0
    private var waiting: [CheckedContinuation<Void, Never>] = []

    init(
        clients: any ClientsAPI,
        businessId: String,
        now: @escaping () -> Date = { .now },
        read: @escaping @Sendable (URL) async -> Data? = { try? await PetFaces.network.data(from: $0).0 }
    ) {
        self.clients = clients
        self.businessId = businessId
        self.now = now
        self.read = read
    }

    private nonisolated static let network = URLSession(configuration: .ephemeral)

    func known(_ photoId: String) -> UIImage? { pictures[photoId] }

    /// The photo, small. Nil when it could not be read, and then it is asked for again the next time its row shows.
    func picture(_ photoId: String) async -> UIImage? {
        if let known = pictures[photoId] { return known }
        await takeTurn()
        defer { endTurn() }
        guard !Task.isCancelled else { return nil }
        if let known = pictures[photoId] { return known }
        guard let address = await address(photoId), let data = await read(address),
              let picture = await PhotoDrawing.image(data, longestSide: Self.longestSide)
        else {
            addresses[photoId] = nil
            return nil
        }
        pictures[photoId] = picture
        return picture
    }

    private func address(_ photoId: String) async -> URL? {
        if let known = addresses[photoId], now().timeIntervalSince(known.at) < Self.goodFor { return known.url }
        guard let url = try? await clients.fileAddress(.photo(photoId), of: businessId) else { return nil }
        addresses[photoId] = (url, now())
        return url
    }

    private func takeTurn() async {
        if running >= Self.atOnce {
            // The one that ends hands its turn over, so the count stays as it is.
            await withCheckedContinuation { waiting.append($0) }
        } else {
            running += 1
        }
    }

    private func endTurn() {
        if waiting.isEmpty { running -= 1 } else { waiting.removeFirst().resume() }
    }
}

extension PetFaces {
    private static var kept: (whose: String, faces: [String: PetFaces])?

    /// Whoever was signed in has left, and the photos go with them.
    static func forget() {
        kept = nil
    }

    /// One set for each salon while one person is signed in. Another person starts with none.
    static func of(_ session: Session, _ businessId: String) -> PetFaces {
        let whose = "\(ObjectIdentifier(session)) \(session.person?.id ?? "")"
        var faces = kept?.whose == whose ? kept?.faces ?? [:] : [:]
        let one = faces[businessId] ?? PetFaces(clients: session.desk.clients, businessId: businessId)
        faces[businessId] = one
        kept = (whose, faces)
        return one
    }
}

/// A small photo to know the pet by. Its place always has the same size and
/// starts with the pet's initial, which stays when there is no photo or it
/// does not open. VoiceOver hears the name beside it instead.
struct PetFace: View {
    let name: String
    let photoId: String?
    let faces: PetFaces
    var isLarge = false

    @State private var picture: UIImage?
    @State private var isSeen = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let side: CGFloat = isLarge ? 64 : 44
        Palette.fill.color
            .overlay {
                Text(verbatim: name.trimmingCharacters(in: .whitespaces).prefix(1).uppercased())
                    .font(.system(size: isLarge ? 26 : 17, weight: .semibold))
                    .foregroundStyle(Palette.onFill.color)
            }
            .overlay {
                if let picture {
                    Image(uiImage: picture)
                        .resizable()
                        .aspectRatio(contentMode: .fill)
                        .transition(.opacity)
                }
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            .accessibilityHidden(true)
            .onScrollVisibilityChange(threshold: 0.01) { isSeen = $0 }
            .task(id: isSeen ? photoId : nil) {
                guard isSeen, let photoId, picture == nil else { return }
                if let known = faces.known(photoId) {
                    picture = known
                } else if let found = await faces.picture(photoId), !Task.isCancelled {
                    withAnimation(reduceMotion ? nil : Motion.fade.animation) { picture = found }
                }
            }
    }
}
