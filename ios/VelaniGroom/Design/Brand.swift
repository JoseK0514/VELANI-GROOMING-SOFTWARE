import SwiftUI

/// One piece of the official artwork, and where things are in its file, in the file's own units.
struct Artwork: Sendable {
    let image: ImageResource
    let file: CGSize
    /// What is drawn, without the empty border the file has around it.
    let drawn: CGRect
    /// Velo alone.
    let velo: CGRect
}

/// The brand in one place. The files in the asset catalog are the supplied
/// ones: espresso on a light page, ivory on a dark one. They are never redrawn,
/// recolored or set in a font. The colors are in `Palette`, and the web app
/// holds the same numbers in `src/core/brand.ts`.
enum Brand {
    /// The product's name. It is the same in every language. VELANI is the company behind it.
    static let name = "PomBop"
    /// Velo over the lettering.
    static let logo = Artwork(
        image: .logo,
        file: CGSize(width: 1322, height: 1200),
        drawn: CGRect(x: 77, y: 177, width: 1169, height: 922),
        velo: CGRect(x: 334, y: 177, width: 655, height: 560)
    )
    /// Velo alone.
    static let velo = Artwork(
        image: .velo,
        file: CGSize(width: 1440, height: 1280),
        drawn: CGRect(x: 66, y: 80, width: 1309, height: 1120),
        velo: CGRect(x: 66, y: 80, width: 1309, height: 1120)
    )
    /// In the logo's file nothing is drawn on this line, between Velo's feet and the lettering.
    static let nameTop = 767.0
}

/// A piece of the artwork, as wide as `width` where it is drawn. The file's empty border takes no room.
struct BrandPicture: View {
    let art: Artwork
    let width: CGFloat
    /// Where Velo is, in a moment that moves it.
    var step = VeloStep.rest
    /// The part of the file that shows, as shares from its top.
    var shows: ClosedRange<CGFloat> = 0...1

    var body: some View {
        let scale = width / art.drawn.width
        let size = CGSize(width: art.file.width * scale, height: art.file.height * scale)
        Image(art.image)
            .resizable()
            .frame(width: size.width, height: size.height)
            .mask {
                Rectangle()
                    .padding(.top, size.height * shows.lowerBound)
                    .padding(.bottom, size.height * (1 - shows.upperBound))
            }
            .rotationEffect(
                .degrees(step.degrees),
                anchor: UnitPoint(x: art.velo.midX / art.file.width, y: art.velo.maxY / art.file.height)
            )
            .offset(x: step.x * art.velo.width * scale, y: step.y * art.velo.width * scale)
            .opacity(step.opacity)
            .padding(EdgeInsets(
                top: -art.drawn.minY * scale,
                leading: -art.drawn.minX * scale,
                bottom: -(art.file.height - art.drawn.maxY) * scale,
                trailing: -(art.file.width - art.drawn.maxX) * scale
            ))
    }
}

/// The logo, for the pages a person sees before they are in a salon. When it
/// `arrives`, Velo trots onto the name, which is there from the start.
struct Wordmark: View {
    var arrives = false
    /// For the shortest phones.
    var isSmall = false
    /// Holds one instant, in seconds. For pictures.
    var at: Double?
    /// It grows with the text, until it would crowd the smallest phone.
    @ScaledMetric(relativeTo: .headline) private var scaled = 144.0

    var body: some View {
        let width = min(scaled, 172) * (isSmall ? 0.56 : 1)
        let split = Brand.nameTop / Brand.logo.file.height
        ZStack {
            if arrives || at != nil {
                BrandPicture(art: Brand.logo, width: width, shows: split...1)
                MotionPlayer(seconds: Motion.Length.veloArrives, at: at) { time in
                    BrandPicture(art: Brand.logo, width: width, step: MotionDrawings.veloArrives(time), shows: 0...split)
                }
            } else {
                BrandPicture(art: Brand.logo, width: width)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: Brand.name))
        .accessibilityAddTraits(.isImage)
    }
}

/// The day is empty: Velo trots in and stands.
struct VeloArrives: View {
    var plays = true
    var at: Double?

    var body: some View {
        MotionPlayer(seconds: Motion.Length.veloArrives, plays: plays, at: at) { time in
            BrandPicture(art: Brand.velo, width: 104, step: MotionDrawings.veloArrives(time))
        }
        .accessibilityHidden(true)
    }
}

/// The last pet of the day has gone: Velo trots out to the right. The space it crossed stays, empty.
struct VeloLeaves: View {
    var plays = true
    var at: Double?

    var body: some View {
        MotionPlayer(seconds: Motion.Length.veloLeaves, plays: plays, at: at) { time in
            BrandPicture(art: Brand.velo, width: 52, step: MotionDrawings.veloLeaves(time))
        }
        .padding(.top, Metrics.space4)
        .frame(width: 150, alignment: .leading)
        // It leaves past an edge that is not there, so it does not look cut off.
        .mask {
            HStack(spacing: 0) {
                Rectangle()
                LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: 28)
            }
        }
        .accessibilityHidden(true)
    }
}
