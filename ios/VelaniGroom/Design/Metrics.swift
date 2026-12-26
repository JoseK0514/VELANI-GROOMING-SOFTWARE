import SwiftUI

/// Sizes shared by every screen, in points.
enum Metrics {
    static let space4: CGFloat = 4
    static let space8: CGFloat = 8
    static let space12: CGFloat = 12
    static let space16: CGFloat = 16
    static let space24: CGFloat = 24
    /// Over what stands alone near the top of an empty page, such as the line that says it is being read.
    static let pageTop: CGFloat = 96

    /// The corner of a button or a field.
    static let controlRadius: CGFloat = 14
    /// The height of a primary button before larger text grows it.
    static let controlHeight: CGFloat = 52
    /// The smallest area a finger can be asked to hit.
    static let minimumTarget: CGFloat = 44
}

extension View {
    /// The label of a text button, with room for a finger on all sides. It goes
    /// inside the button: a frame around the button leaves the room dead.
    nonisolated func fingerRoom(_ alignment: Alignment = .leading) -> some View {
        frame(minWidth: Metrics.minimumTarget, minHeight: Metrics.minimumTarget, alignment: alignment)
            .contentShape(Rectangle())
    }
}
