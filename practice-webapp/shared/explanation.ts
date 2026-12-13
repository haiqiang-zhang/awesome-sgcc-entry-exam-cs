// Imports and archived practice attempts can both contain printed-source labels.
export function cleanExplanation(text: string): string {
  return text
    .replace(/^卷面解析[ \t　]*[（(]答案册第[\d\s、，,至到–—-]+页[）)][ \t　：:]*/gm, "")
    .replace(/^补充解析[ \t　：:]+/gm, "")
    .replace(/^其他版本原解析[ \t　：:]+/gm, "另一种解读认为，")
    .replace(/^原卷考点[：:]/gm, "考点：")
    .replace(/(?:\n\n)?^答案依据：本套原始答案表；原照片只提供考点标签，未附详细解析。$/gm, "")
    .replace(/ 答案册为[A-Z]+，独立复核参考为([A-Z]+)[，；](?:更正参考不自动判分|按更正参考答案保留，不自动判分)。/g, " 本题参考答案为 $1，暂不自动判分。");
}
