import type { Api, Operation, Role } from "./api";
import { registerAccessPaths } from "./access";
import { registerAccountPaths } from "./account";
import { registerBusinessPaths } from "./business";
import { registerCatalogPaths } from "./catalog";
import { registerClientPaths } from "./clients";
import { registerDayPaths } from "./day";
import { registerDocumentPaths } from "./documents";
import {
  registerMessagePaths,
  registerPaymentPaths,
  registerReportPaths,
  registerSyncPaths,
} from "./operations";
import { registerPetPaths } from "./pets";
import { registerSchedulingPaths } from "./scheduling";
import { registerTeamPaths } from "./team";

/** Every operation of the API, in the order the contract lists them. */
export function registerAllPaths(api: Api): void {
  registerAccountPaths(api);
  registerAccessPaths(api);
  registerBusinessPaths(api);
  registerTeamPaths(api);
  registerCatalogPaths(api);
  registerClientPaths(api);
  registerPetPaths(api);
  registerDocumentPaths(api);
  registerSchedulingPaths(api);
  registerDayPaths(api);
  registerPaymentPaths(api);
  registerMessagePaths(api);
  registerSyncPaths(api);
  registerReportPaths(api);
}

export interface OperationRule {
  /** Who may call it. */
  roles: readonly Role[];
  /** A change is anything but a read: it needs a key and an active subscription. */
  changes: boolean;
  /** A change made without a key, because repeating it is harmless. */
  keyless: boolean;
  /** Refused in a staff session. */
  personal: boolean;
  /** Refused until the person has just confirmed it is them. */
  identity: boolean;
  /** The status of a successful answer. */
  status: number;
}

let rules: Map<string, OperationRule> | undefined;

/**
 * The roles and the success status of an operation, read from the same
 * definitions that generate the contract. The server enforces what the
 * contract says, so the two cannot drift apart.
 */
export function operationRule(operationId: string): OperationRule {
  if (!rules) {
    const found = new Map<string, OperationRule>();
    const record = (operation: Operation) =>
      found.set(operation.operationId, {
        roles: operation.roles,
        changes: operation.method !== "get",
        keyless: operation.keyless ?? false,
        personal: operation.personal ?? false,
        identity: operation.identity ?? false,
        status: operation.ok.status ?? 200,
      });
    registerAllPaths({ registry: undefined as never, op: record });
    rules = found;
  }
  const rule = rules.get(operationId);
  if (!rule) throw new Error(`the contract has no operation named ${operationId}`);
  return rule;
}
