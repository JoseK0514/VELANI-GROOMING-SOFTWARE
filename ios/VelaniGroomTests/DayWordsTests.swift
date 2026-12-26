import Foundation
import Testing
@testable import VelaniGroom

@Suite("Words and numbers on Today")
struct DayWordsTests {
    private let sanJuan = TimeZone(identifier: "America/Puerto_Rico")!
    private let english = Locale(identifier: "en_US")
    private let spanish = Locale(identifier: "es_PR")

    @Test("Times are the salon's, not the phone's")
    func time() {
        // 13:00 UTC is 9:00 in San Juan.
        #expect(DayWords.time(Fixture.morning, in: sanJuan, locale: english).replacing("\u{202F}", with: " ") == "9:00 AM")
        let madrid = TimeZone(identifier: "Europe/Madrid")!
        #expect(DayWords.time(Fixture.morning, in: madrid, locale: english).replacing("\u{202F}", with: " ") == "2:00 PM")
    }

    @Test("A drop-off window shows both ends, an exact time shows one")
    func window() {
        let later = Fixture.morning.addingTimeInterval(1800)
        let window = DayWords.window(from: Fixture.morning, to: later, in: sanJuan, locale: english)
        #expect(window.contains("9:00"))
        #expect(window.contains("9:30"))
        let exact = DayWords.window(from: Fixture.morning, to: Fixture.morning, in: sanJuan, locale: english)
        #expect(exact.replacing("\u{202F}", with: " ") == "9:00 AM")
    }

    @Test("The date line starts with a capital in both languages")
    func dateLine() {
        #expect(DayWords.dateLine(Fixture.morning, in: sanJuan, locale: english) == "Thursday, December 24")
        #expect(DayWords.dateLine(Fixture.morning, in: sanJuan, locale: spanish) == "Jueves, 24 de diciembre")
        #expect(DayWords.dayInSentence(Fixture.morning, in: sanJuan, language: .es, locale: spanish) == "jueves, 24 de diciembre")
        #expect(DayWords.dayInSentence(Fixture.morning, in: sanJuan, language: .en, locale: english) == "Thursday, December 24")
    }

    @Test("History shows the time for the day of the visit and the date for other days")
    func moment() {
        let same = DayWords.moment(Fixture.morning.addingTimeInterval(300), visitDay: Fixture.morning, in: sanJuan, locale: english)
        #expect(same.replacing("\u{202F}", with: " ") == "9:05 AM")
        let earlier = DayWords.moment(Fixture.morning.addingTimeInterval(-4 * 86400), visitDay: Fixture.morning, in: sanJuan, locale: english)
        #expect(earlier.contains("Dec 20"))
    }

    @Test("Money is dollars and cents")
    func money() {
        #expect(DayWords.money(5500, locale: english) == "$55.00")
        #expect(DayWords.money(4505, locale: english) == "$45.05")
        #expect(DayWords.money(0, locale: english) == "$0.00")
    }

    @Test("A phone number from Puerto Rico or the mainland reads the usual way, and any other stays as saved")
    func phone() {
        #expect(DayWords.phone("+17875550163") == "(787) 555-0163")
        #expect(DayWords.phone("+13055550142") == "(305) 555-0142")
        #expect(DayWords.phone("(787) 555-0163") == "(787) 555-0163")
        #expect(DayWords.phone("+34911234567") == "+34911234567")
        #expect(DayWords.phone("555-0163") == "555-0163")
    }

    @Test("Services are named in the language of the phone")
    func services() {
        let names = [TwoNames(en: "Full groom", es: "Grooming completo"), TwoNames(en: "Nail trim", es: "Corte de uñas")]
        #expect(DayWords.services(names, in: .en) == "Full groom, Nail trim")
        #expect(DayWords.services(names, in: .es) == "Grooming completo, Corte de uñas")
    }

    @Test("A row says what the pet comes for until it arrives, then where it stands")
    func rowLine() {
        #expect(Fixture.visit("a", .scheduled).rowLine(in: sanJuan).text == "Full groom")
        #expect(Fixture.visit("a", .ready).rowLine(in: sanJuan).tone == .good)
        #expect(Fixture.visit("a", .completed).rowLine(in: sanJuan).tone == .quiet)
    }

    @Test("A title says it for a pet that has left or did not come, and never for one that is still here")
    func saidByTheTitle() {
        let said = [VisitStatus.scheduled, .checkedIn, .inProgress, .ready, .completed, .noShow, .cancelled]
            .filter { Fixture.visit("a", $0).isSaidByItsTitle }
        #expect(said == [.completed, .noShow, .cancelled])
    }

    @Test("Two pets are named, not counted. More than the names show, or than three, are counted too")
    func countsWhatTheNamesDoNotShow() {
        let pets = ["a", "b", "c", "d"].map { Fixture.visit($0, .scheduled) }
        func shows(_ count: Int, _ visits: Int) -> Bool {
            TodayModel.Attention(kind: .notConfirmed, count: count, visits: Array(pets.prefix(visits))).showsCount
        }
        #expect([shows(1, 1), shows(2, 2), shows(3, 3), shows(1, 0)] == [false, false, false, false])
        #expect([shows(4, 4), shows(2, 1), shows(2, 0)] == [true, true, true])
    }

    @Test("What is owed shows for a pet that is ready and for one that has left")
    func owedCents() {
        #expect(Fixture.visit("a", .ready, dueCents: 5500).owedCents == 5500)
        #expect(Fixture.visit("a", .completed, dueCents: 5500).owedCents == 5500)
        #expect(Fixture.visit("a", .ready).owedCents == nil)
        #expect(Fixture.visit("a", .inProgress, dueCents: 5500).owedCents == nil)
    }

    @Test("A time after a word takes the Spanish article, which is la for one o'clock")
    func clock() {
        let nine = DayWords.clock(Fixture.morning, in: sanJuan, language: .es, locale: spanish)
        #expect(nine.hasPrefix("las 9:00"))
        let one = DayWords.clock(Fixture.morning.addingTimeInterval(4 * 3600 + 300), in: sanJuan, language: .es, locale: spanish)
        #expect(one.hasPrefix("la 1:05"))
        let eleven = DayWords.clock(Fixture.morning.addingTimeInterval(2 * 3600), in: sanJuan, language: .es, locale: spanish)
        #expect(eleven.hasPrefix("las 11:00"))
        let english = DayWords.clock(Fixture.morning, in: sanJuan, language: .en, locale: english)
        #expect(english.hasPrefix("9:00"))
    }

    @Test("A row carries the alerts that can hurt someone, the most urgent first")
    func criticalAlerts() {
        let alerts = [PetAlert.Code.senior, .allergies, .nervous, .aggressiveWithDogs, .bites].map { PetAlert(code: $0) }
        #expect(alerts.critical.map(\.code) == [.bites, .aggressiveWithDogs, .allergies])
        #expect([PetAlert(code: .senior)].critical.isEmpty)
        // The open visit shows them all, with those first.
        #expect(alerts.inUrgency.map(\.code) == [.bites, .aggressiveWithDogs, .allergies, .senior, .nervous])
    }

    @Test("An alert note reads in the phone's language, with the original under a translation")
    func alertNote() {
        let alert = PetAlert(code: .bites, detail: "Muerde al cortar las uñas", detailLanguage: .es, translation: "Bites during nail trims")
        #expect(alert.note(for: .es)?.main == "Muerde al cortar las uñas")
        #expect(alert.note(for: .es)?.original == nil)
        #expect(alert.note(for: .en)?.main == "Bites during nail trims")
        #expect(alert.note(for: .en)?.original == "Muerde al cortar las uñas")

        let untranslated = PetAlert(code: .other, detail: "Trae su propia toalla", detailLanguage: .es, translation: nil)
        #expect(untranslated.note(for: .en)?.main == "Trae su propia toalla")
        #expect(PetAlert(code: .senior).note(for: .en) == nil)
    }

    @Test("The date on screen is the day the server answered for")
    func shownDate() {
        let noon = TodayModel.noon(of: "2026-12-24", in: sanJuan)
        #expect(noon == Fixture.morning.addingTimeInterval(3 * 3600))
        #expect(TodayModel.noon(of: "not a date", in: sanJuan) == nil)
    }
}
