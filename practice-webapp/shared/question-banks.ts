import type { QuestionBank } from "./types.ts";

/** Scalar fields are accepted only at import/read boundaries for old snapshots. */
export interface BankMembershipInput {
  banks?: readonly QuestionBank[];
  bankId?: string;
  bank?: string;
}
export function questionBanks(question: BankMembershipInput): QuestionBank[] {
  if (Array.isArray(question.banks)) return question.banks;
  return typeof question.bankId === "string" &&
    typeof question.bank === "string"
    ? [{ id: question.bankId, name: question.bank }]
    : [];
}
export function normalizeQuestionBanks<T extends object>(
  question: T,
): Omit<T, "bankId" | "bank"> & { banks: QuestionBank[] } {
  const {
    bankId: _bankId,
    bank: _bank,
    ...rest
  } = question as T & BankMembershipInput;
  return {
    ...rest,
    banks: questionBanks(question as BankMembershipInput).map((bank) => ({
      ...bank,
    })),
  };
}
export const isSimulationBank = (id: string): boolean =>
  id === "mock-exams" || id.startsWith("simulation-");

export const belongsToPractice = (question: BankMembershipInput): boolean =>
  questionBanks(question).some((bank) => !isSimulationBank(bank.id));

export const belongsToBank = (
  question: BankMembershipInput,
  bankId: string,
): boolean =>
  Array.isArray(question.banks)
    ? question.banks.some((bank) => bank.id === bankId)
    : question.bankId === bankId;
export const bankNames = (question: BankMembershipInput): string =>
  questionBanks(question)
    .map((bank) => bank.name)
    .join("、");
/** A scope context, never a replacement for the complete membership list. */
export function primaryBank(
  question: BankMembershipInput,
  preferredId?: string,
): QuestionBank {
  const banks = questionBanks(question);
  const bank = banks.find((bank) => bank.id === preferredId) ?? banks[0];
  if (!bank) throw new Error("题目缺少题库归属");
  return bank;
}
