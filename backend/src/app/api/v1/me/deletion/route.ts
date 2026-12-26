import { deleteAccount, previewAccountDeletion } from "@/server/account/leaving";

export const dynamic = "force-dynamic";
export const GET = previewAccountDeletion;
export const POST = deleteAccount;
