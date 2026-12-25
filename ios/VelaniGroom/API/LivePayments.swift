import Foundation
import OpenAPIRuntime

/// Money at pickup and handing a pet over, through the generated client.
struct LivePayments: PaymentsAPI {
    let client: Client

    func record(_ entry: NewEntry, on visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> RecordedEntry {
        let output = try await APIFailure.guarding {
            try await client.recordPayment(
                path: .init(businessId: businessId, appointmentId: visitId),
                headers: .init(idempotencyKey: attempt.key),
                // The try's key names the entry, so one try can never record two,
                // and a try that got no answer is found on the visit by its id.
                body: .json(.init(
                    id: attempt.key,
                    kind: entry.kind.wire,
                    amountCents: entry.cents,
                    method: entry.method.wire,
                    reference: entry.reference,
                    tipForId: entry.tipForId,
                    answersId: entry.answersId,
                    receivedAt: attempt.at
                ))
            )
        }
        switch output {
        case .created(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 201) }
            return RecordedEntry(entry: MoneyEntry(body.payment), balance: Balance(body.balance))
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func handOver(_ release: NewRelease, visit visitId: String, of businessId: String, attempt: Attempt) async throws(APIFailure) -> VisitDetail {
        let output = try await APIFailure.guarding {
            try await client.completePickup(
                path: .init(businessId: businessId, appointmentId: visitId),
                headers: .init(idempotencyKey: attempt.key),
                body: .json(.init(
                    occurredAt: attempt.at,
                    releasedToContactId: release.contactId,
                    releasedToName: release.name,
                    releaseAuthorizedBy: release.authorizedBy
                ))
            )
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return VisitDetail(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .conflict(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 409)
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }

    func dayMoney(on serviceDate: String, at locationId: String, of businessId: String) async throws(APIFailure) -> DayMoney {
        let output = try await APIFailure.guarding {
            try await client.getDayMoney(path: .init(businessId: businessId, locationId: locationId, serviceDate: serviceDate))
        }
        switch output {
        case .ok(let answer):
            guard let body = try? answer.body.json else { throw .unexpected(status: 200) }
            return DayMoney(body)
        case .unauthorized: throw .signedOut
        case .forbidden(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 403)
        case .notFound: throw .notFound
        case .unprocessableContent(let refusal): throw APIFailure(try? refusal.body.applicationProblemJson, status: 422)
        case .undocumented(let status, _): throw .unexpected(status: status)
        }
    }
}

extension DayMoney {
    init(_ day: Components.Schemas.DayMoney) {
        self.init(
            methods: day.methods.map {
                DayMethod(
                    method: PaymentMethod($0.method),
                    paymentCents: $0.paymentCents,
                    tipCents: $0.tipCents,
                    refundCents: $0.refundCents,
                    netCents: $0.netCents
                )
            },
            netCents: day.netCents
        )
    }
}

extension VisitMoney {
    init(_ payments: [Components.Schemas.Payment], balance: Components.Schemas.Balance, release: Components.Schemas.Release?) {
        self.init(
            entries: payments.map { MoneyEntry($0) },
            balance: Balance(balance),
            release: release.map { Release(name: $0.releasedToName, authorizedBy: $0.releaseAuthorizedBy) }
        )
    }
}

extension MoneyEntry {
    init(_ payment: Components.Schemas.Payment) {
        self.init(
            id: payment.id,
            kind: PaymentKind(payment.kind),
            cents: payment.amountCents,
            method: PaymentMethod(payment.method),
            reference: payment.reference,
            tipForId: payment.tipForId,
            answersId: payment.answersId,
            byId: payment.recordedBy,
            at: payment.receivedAt
        )
    }
}

extension Balance {
    init(_ balance: Components.Schemas.Balance) {
        self.init(
            chargeCents: balance.chargeCents,
            paidCents: balance.paidCents,
            tipCents: balance.tipCents,
            refundedCents: balance.refundedCents,
            dueCents: balance.dueCents
        )
    }
}

extension PaymentKind {
    init(_ wire: Components.Schemas.PaymentKind) {
        switch wire {
        case .payment: self = .payment
        case .deposit: self = .deposit
        case .tip: self = .tip
        case .refund: self = .refund
        case .reversal: self = .reversal
        }
    }

    var wire: Components.Schemas.PaymentKind {
        switch self {
        case .payment: .payment
        case .deposit: .deposit
        case .tip: .tip
        case .refund: .refund
        case .reversal: .reversal
        }
    }
}

extension PaymentMethod {
    init(_ wire: Components.Schemas.PaymentMethod) {
        switch wire {
        case .cash: self = .cash
        case .athMovil: self = .athMovil
        case .card: self = .card
        case .bankTransfer: self = .bankTransfer
        case .check: self = .check
        case .other: self = .other
        }
    }

    var wire: Components.Schemas.PaymentMethod {
        switch self {
        case .cash: .cash
        case .athMovil: .athMovil
        case .card: .card
        case .bankTransfer: .bankTransfer
        case .check: .check
        case .other: .other
        }
    }
}
