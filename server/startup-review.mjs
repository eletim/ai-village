// Terminal observation explains a setup gate; it never acknowledges an input.
export function startupReview(content=''){
 if(/Hooks need review|\d+ hooks? (?:are|is) new or changed/i.test(content))return {kind:'hooks',message:'Codexのフック信頼確認（Hooks need review）で起動が停止しています。PurpleMuxでフックの内容を確認してください。入力の受付は未確認です。'};
 if(/Do you trust|trust this|trust the contents/i.test(content))return {kind:'directory',message:'作業場所の信頼確認が必要です。PurpleMuxで確認してください。'};
 return null;
}
