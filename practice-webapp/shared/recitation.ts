import { questionBanks, type BankMembershipInput } from "./question-banks.ts";

/** Opt-in scope policy shared by all round sources and the library. */
export interface RecitationPreferences {
  bankIds: string[];
  subjectIds: string[];
}
export const emptyRecitationPreferences = (): RecitationPreferences => ({
  bankIds: [],
  subjectIds: [],
});
export function allowsRecitation(
  preferences: RecitationPreferences,
  question: BankMembershipInput & { subjectId: string },
): boolean {
  return (
    questionBanks(question).some((bank) =>
      preferences.bankIds.includes(bank.id),
    ) || preferences.subjectIds.includes(question.subjectId)
  );
}
