import Testing
import UIKit
@testable import VelaniGroom

/// The picture that is saved, read back pixel by pixel.
@Suite("The picture of a signature")
@MainActor
struct SignaturePaperTests {
    /// How far apart the first and the last black column and row are, in points.
    private func reach(_ paper: SignaturePaper) throws -> CGSize {
        let image = try #require(UIImage(data: paper.picture())?.cgImage)
        let context = try #require(CGContext(
            data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
        ))
        context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
        let pixels = try #require(context.data).assumingMemoryBound(to: UInt8.self)
        // The pixels belong to the context, so it has to stay until they are read.
        let black = withExtendedLifetime(context) { (0..<image.width * image.height).filter { pixels[$0] < 128 } }
        guard !black.isEmpty else { return .zero }
        let (xs, ys) = (black.map { $0 % image.width }, black.map { $0 / image.width })
        let scale = CGFloat(image.width) / paper.bounds.width
        return CGSize(width: CGFloat(xs.max()! - xs.min()! + 1) / scale, height: CGFloat(ys.max()! - ys.min()! + 1) / scale)
    }

    private func paper(width: CGFloat = 343, _ lines: [[CGPoint]]) -> SignaturePaper {
        let paper = SignaturePaper(frame: CGRect(x: 0, y: 0, width: width, height: 176))
        for line in lines { add(line, to: paper) }
        return paper
    }

    private func add(_ line: [CGPoint], to paper: SignaturePaper) {
        paper.ink.start(at: line[0], on: paper.bounds.size)
        for point in line.dropFirst() { paper.ink.move(to: point) }
        paper.ink.end()
    }

    @Test("Two samples 24 points apart leave 24 points of ink")
    func sparse() throws {
        let paper = paper([[CGPoint(x: 74, y: 80), CGPoint(x: 98, y: 80)]])
        #expect(paper.ink.mark == .signed)
        #expect(try reach(paper).width >= 24)
    }

    @Test("A line that leaves the pad at once leaves a small mark, and is not a signature")
    func pastTheEdge() throws {
        let paper = paper([[CGPoint(x: 4, y: 80), CGPoint(x: -60, y: 80)]])
        #expect(paper.ink.mark == .tooSmall)
        #expect(try reach(paper).width < 8)
    }

    @Test("A narrower pad still holds the signature, also after a dot")
    func narrower() throws {
        let paper = paper(width: 448, [[CGPoint(x: 330, y: 80), CGPoint(x: 427, y: 60)]])
        let before = try reach(paper)
        paper.frame.size.width = 288
        #expect(abs(try reach(paper).width - before.width) < 1)
        add([CGPoint(x: 20, y: 20)], to: paper)
        #expect(paper.ink.mark == .signed)
        #expect(try reach(paper).width > 97)
    }

    @Test("A line along the edge keeps its whole thickness, on this pad and on a narrower one")
    func alongTheEdge() throws {
        let paper = paper(width: 448, [[CGPoint(x: 460, y: 40), CGPoint(x: 460, y: 41)], [CGPoint(x: 448, y: 40), CGPoint(x: 448, y: 120)]])
        let before = try reach(paper).width
        #expect(before >= 2)
        paper.frame.size.width = 288
        #expect(abs(try reach(paper).width - before) < 0.7)
    }

    @Test("A dot shows as a dot")
    func dot() throws {
        let size = try reach(paper([[CGPoint(x: 50, y: 50)]]))
        #expect(size.width > 1)
        #expect(size.width < 4)
    }
}
