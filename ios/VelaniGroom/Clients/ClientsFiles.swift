import AVFoundation
import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Draws photos in the size that is needed, without opening the whole picture first.
enum PhotoDrawing {
    /// The photo as a JPEG, turned the right way up, at most this many pixels on its longer side.
    static func jpeg(_ photo: Data, longestSide: Int) async -> Data? {
        guard let drawn = draw(photo, longestSide: longestSide) else { return nil }
        let data = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(data as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(target, drawn, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(target) ? data as Data : nil
    }

    static func image(_ photo: Data, longestSide: Int) async -> UIImage? {
        draw(photo, longestSide: longestSide).map { UIImage(cgImage: $0) }
    }

    private static func draw(_ photo: Data, longestSide: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(photo as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: longestSide,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }
}

extension FileModel {
    /// What a sheet with a file shows on its button and above it.
    func progress(_ work: ClientsWork) -> ClientsProgress {
        switch step {
        case .sending: ClientsProgress(working: String(localized: "Sending the file"))
        case .saving: ClientsProgress(working: work.line)
        case .failed: ClientsProgress(notice: failure?.fileNotice(for: work))
        case .empty, .preparing, .ready, .saved: ClientsProgress()
        }
    }
}

/// Takes a photo with the camera, or a photo or a file that is already there,
/// and shows it until its record is saved.
struct ClientsFileField: View {
    let model: FileModel
    let label: LocalizedStringKey
    var takesPDF = false

    @State private var preview: UIImage?
    @State private var picked: PhotosPickerItem?
    @State private var isOpening = false
    @State private var isCameraOpen = false
    @State private var isCameraOff = false
    @State private var isChoosingFile = false
    @Environment(\.openURL) private var openURL

    private var isOnItsWay: Bool { model.step == .sending || model.step == .saving || model.step == .saved }

    var body: some View {
        VStack(alignment: .leading, spacing: Metrics.space8) {
            FieldTitle(label)
            VStack(alignment: .leading, spacing: Metrics.space8) {
                if isOpening || model.step == .preparing {
                    HStack(spacing: Metrics.space8) {
                        PawProgress(size: 22)
                        Text("Getting the file ready")
                    }
                    .foregroundStyle(Palette.secondaryText.color)
                    .frame(minHeight: Metrics.minimumTarget)
                    .accessibilityElement(children: .combine)
                } else if let file = model.file {
                    chosen(file)
                }
                ways
                    .disabled(model.isBusy || isOpening || isOnItsWay)
            }
            .padding(.horizontal, Metrics.space16)
            .padding(.vertical, Metrics.space8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card.color, in: RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            if let problem = model.problem {
                StatusNote(.failed, notice: problem.notice)
                    .padding(.horizontal, Metrics.space4)
                    .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: model.step)
        .animation(.easeOut(duration: 0.2), value: model.problem)
        .announces(model.problem?.notice)
        .task(id: model.file) {
            guard let file = model.file, file.type != .pdf else { return preview = nil }
            preview = await PhotoDrawing.image(file.data, longestSide: 1200)
        }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            open(item)
        }
        .fileImporter(isPresented: $isChoosingFile, allowedContentTypes: takesPDF ? [.image, .pdf] : [.image]) { open($0) }
        .fullScreenCover(isPresented: $isCameraOpen) {
            CameraPage { photo in
                isCameraOpen = false
                if let photo { Task { await model.choose(photo, type: FileType.jpeg.rawValue) } }
            }
            .ignoresSafeArea()
        }
        .alert("The camera is off for VELANI", isPresented: $isCameraOff) {
            Button("Open Settings") {
                if let settings = URL(string: UIApplication.openSettingsURLString) { openURL(settings) }
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func chosen(_ file: ReadyFile) -> some View {
        if file.type != .pdf {
            Group {
                if let preview {
                    Image(uiImage: preview)
                        .resizable()
                        .scaledToFit()
                        .transition(.opacity)
                } else {
                    Color.clear
                }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 176)
            .background(Palette.fill.color, in: RoundedRectangle(cornerRadius: Metrics.space8, style: .continuous))
            .padding(.top, Metrics.space8)
            .animation(.easeOut(duration: 0.2), value: preview)
            .accessibilityLabel("The photo to send")
        }
        HStack(alignment: .firstTextBaseline, spacing: Metrics.space12) {
            if file.type == .pdf { Text(verbatim: "PDF") } else { Text("Photo") }
            Text(verbatim: size(of: file))
                .monospacedDigit()
                .foregroundStyle(Palette.secondaryText.color)
        }
        .font(.body)
        .foregroundStyle(Palette.text.color)
        .accessibilityElement(children: .combine)
        // The bar has its place before anything is sent, so the sheet does not grow under a finger.
        ProgressView(value: model.progress)
            .tint(Palette.accentText.color)
            .opacity(isOnItsWay ? 1 : 0)
            .animation(.linear(duration: 0.2), value: model.progress)
            .accessibilityLabel("Sent")
            .accessibilityHidden(!isOnItsWay)
    }

    private var ways: some View {
        // The picker draws its words away from the main actor, so they are read here.
        let isFirst = model.file == nil
        return VStack(alignment: .leading, spacing: 0) {
            // A simulator has no camera.
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                ClientsLink("Take a photo") { openCamera() }
            }
            PhotosPicker(selection: $picked, matching: .images, preferredItemEncoding: .current) {
                Text(isFirst ? "Choose a photo" : "Choose another photo")
                    .font(.body)
                    .padding(.horizontal, Metrics.space4)
                    .frame(minHeight: Metrics.minimumTarget)
                    .contentShape(Rectangle())
            }
            .tint(Palette.accentText.color)
            ClientsLink(isFirst ? "Choose a file" : "Choose another file") { isChoosingFile = true }
        }
        .padding(.leading, -Metrics.space4)
    }

    private func size(of file: ReadyFile) -> String {
        let size = max(0.1, Double(file.data.count) / 1024 / 1024).formatted(.number.precision(.fractionLength(1)))
        return String(localized: "\(size) MB")
    }

    // MARK: Opening

    private func openCamera() {
        Task {
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized: isCameraOpen = true
            case .notDetermined: isCameraOpen = await AVCaptureDevice.requestAccess(for: .video)
            default: isCameraOff = true
            }
        }
    }

    private func open(_ item: PhotosPickerItem) {
        isOpening = true
        Task {
            defer { isOpening = false }
            guard let data = try? await item.loadTransferable(type: Data.self) else { return model.refuse(.unreadable) }
            await model.choose(data, type: ReadyFile.type(item.supportedContentTypes.first?.preferredMIMEType ?? "", name: ""))
        }
    }

    private func open(_ result: Result<URL, any Error>) {
        guard case .success(let url) = result else { return }
        isOpening = true
        Task {
            defer { isOpening = false }
            guard let data = await Self.read(url) else { return model.refuse(.unreadable) }
            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? ""
            await model.choose(data, type: ReadyFile.type(type, name: url.lastPathComponent))
        }
    }

    /// Reads a file another app keeps, away from the main thread.
    private nonisolated static func read(_ url: URL) async -> Data? {
        let isOpen = url.startAccessingSecurityScopedResource()
        defer { if isOpen { url.stopAccessingSecurityScopedResource() } }
        return try? Data(contentsOf: url)
    }
}

/// The phone's camera. Hands back one photo, or nothing when the person cancels.
private struct CameraPage: UIViewControllerRepresentable {
    let onDone: (Data?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onDone: onDone) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let onDone: (Data?) -> Void

        init(onDone: @escaping (Data?) -> Void) {
            self.onDone = onDone
        }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onDone((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.85))
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            onDone(nil)
        }
    }
}

/// A picture kept in the salon's private storage. It holds its place while the
/// address and then the picture arrive. An address works for a few minutes, so
/// a picture that does not open asks for a new one.
struct ClientsPicture: View {
    private enum Shown {
        case waiting
        case picture(UIImage)
        /// The file is not a picture this phone can draw, such as a PDF.
        case other(URL)
        case failed
    }

    let session: Session
    let salon: Membership
    let file: FileRef
    let label: String
    var isWhole = false
    var onOpen: (() -> Void)?

    @State private var shown = Shown.waiting
    @State private var asked = 0

    /// Private pictures are not written to the phone's disk.
    private static let network = URLSession(configuration: .ephemeral)

    var body: some View {
        Palette.fill.color
            .aspectRatio(4 / 3, contentMode: .fit)
            .overlay { inside }
            .clipShape(RoundedRectangle(cornerRadius: Metrics.controlRadius, style: .continuous))
            .contentShape(Rectangle())
            .task(id: asked) { await read() }
    }

    @ViewBuilder private var inside: some View {
        switch shown {
        case .waiting:
            Color.clear
                .accessibilityElement()
                .accessibilityLabel("Opening the file")
                .overlay {
                    PawProgress(size: 22)
                        .foregroundStyle(Palette.secondaryText.color)
                }
        case .picture(let picture):
            if let onOpen {
                Button(action: onOpen) { drawn(picture) }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: label))
            } else {
                drawn(picture)
                    .accessibilityLabel(Text(verbatim: label))
            }
        case .other(let address):
            VStack(spacing: 0) {
                Link("Open the file", destination: address)
                    .tint(Palette.accentText.color)
                    .frame(minHeight: Metrics.minimumTarget)
                again
            }
        case .failed:
            again
        }
    }

    private func drawn(_ picture: UIImage) -> some View {
        Color.clear
            .overlay {
                Image(uiImage: picture)
                    .resizable()
                    .aspectRatio(contentMode: isWhole ? .fit : .fill)
            }
            .contentShape(Rectangle())
            .transition(.opacity)
    }

    private var again: some View {
        ClientsLink("Try again") {
            shown = .waiting
            asked += 1
        }
    }

    private func read() async {
        if case .picture = shown { return }
        do {
            let address = try await session.desk.clients.fileAddress(file, of: salon.businessId)
            let data = try? await Self.network.data(from: address).0
            guard !Task.isCancelled else { return }
            var picture: UIImage?
            if let data { picture = await PhotoDrawing.image(data, longestSide: 1600) }
            withAnimation(.easeOut(duration: 0.2)) { shown = picture.map(Shown.picture) ?? .other(address) }
        } catch {
            guard !Task.isCancelled else { return }
            if error == .signedOut { session.expire() }
            shown = .failed
        }
    }
}
