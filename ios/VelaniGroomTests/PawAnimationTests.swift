import Foundation
import SwiftUI
import Testing
@testable import VelaniGroom

struct PawAnimationTests {
    @Test func aPartNeverLeavesItsRange() {
        for part in PawAnimation.delays.indices {
            for step in 0...240 {
                let value = PawAnimation.opacity(part: part, time: Double(step) * 0.01)
                #expect(value >= PawAnimation.dimOpacity - 0.0001 && value <= 1.0001)
            }
        }
    }

    @Test func thePartsLightUpFromLeftToRightThenThePad() {
        let peaks = PawAnimation.delays.indices.map { part in
            stride(from: 0.0, to: PawAnimation.period, by: 0.005).max { a, b in
                PawAnimation.opacity(part: part, time: a) < PawAnimation.opacity(part: part, time: b)
            } ?? 0
        }
        #expect(peaks == peaks.sorted())
        #expect(Set(peaks).count == peaks.count)
    }

    @Test func theAnimationRepeatsWithoutAJump() {
        for part in PawAnimation.delays.indices {
            let now = PawAnimation.opacity(part: part, time: 0.7)
            let later = PawAnimation.opacity(part: part, time: 0.7 + PawAnimation.period * 3)
            #expect(abs(now - later) < 0.0001)
        }
    }

    @Test func thePawHasFourToesAndAPadInsideItsBox() {
        let parts = PawAnimation.parts
        #expect(parts.count == PawAnimation.delays.count)
        let box = CGRect(x: 0, y: 0, width: PawAnimation.box, height: PawAnimation.box)
        for part in parts {
            #expect(box.contains(part.boundingRect))
        }
    }
}
