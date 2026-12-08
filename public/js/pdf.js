import { esc, fmtDate } from './helpers.js';
import { markRanges } from './grading.js';

function baseStyles() {
  return `
    @page{size:A4;margin:17mm 16mm 18mm}
    *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#172235;font-size:10.5pt;line-height:1.48;margin:0}
    .doc-head{text-align:center;border-bottom:2px solid #172c43;padding-bottom:13px;margin-bottom:18px}
    .doc-kicker{font-size:8pt;letter-spacing:1.6px;text-transform:uppercase;color:#138574;font-weight:bold}
    h1{font-size:19pt;margin:5px 0 4px;color:#13243b}h2{font-size:13pt;margin:21px 0 9px;color:#14273e}
    .subline{font-size:9pt;color:#637286}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px 18px;margin:14px 0 18px}
    .meta div{border-bottom:1px solid #aeb9c5;padding:5px 0;font-size:9pt}.meta b{color:#42536a}
    .instructions{background:#f3f7fa;border:1px solid #dde6ee;border-radius:6px;padding:10px 13px;margin:12px 0 18px;font-size:9pt}
    .question{margin:0 0 15px;break-inside:avoid}.q-head{display:flex;justify-content:space-between;gap:15px;font-weight:bold;margin-bottom:4px}.q-text{margin-bottom:7px}.marks{font-size:9pt;color:#526176;white-space:nowrap}
    .option{padding:2px 0 2px 18px;font-size:9.5pt}.answer-lines{height:33px;border-bottom:1px solid #b7c2ce;margin:4px 0}.answer-lines.tall{height:62px}
    .page-foot{margin-top:25px;padding-top:8px;border-top:1px solid #dbe2e9;color:#738094;font-size:8pt;display:flex;justify-content:space-between}
    table{border-collapse:collapse;width:100%;margin:10px 0 16px}th,td{border:1px solid #ccd5de;padding:7px 8px;text-align:left;font-size:8.5pt}th{background:#edf2f6;font-size:8pt}
    .key-item{border:1px solid #e0e6ec;border-radius:6px;padding:10px 12px;margin:0 0 10px;break-inside:avoid}.key-item h3{font-size:10pt;margin:0 0 6px}.key-item p{margin:4px 0;font-size:9pt}.key-label{color:#637286;font-weight:bold}.grading-note{font-size:8pt;color:#637286;margin:6px 0}.signature{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:25px}.signature div{border-top:1px solid #6d7a8b;padding-top:6px;font-size:8.5pt}
    @media screen{body{max-width:800px;margin:25px auto;padding:25px;background:white;box-shadow:0 6px 35px #182b4015}}
  `;
}
function printHtml(title, body) {
  const win = window.open('', '_blank', 'width=900,height=720');
  if (!win) throw new Error('Your browser blocked the print window. Allow pop-ups for this site and try again.');
  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${baseStyles()}</style></head><body>${body}</body></html>`);
  win.document.close();
  let printed = false;
  const printOnce = () => { if (!printed && !win.closed) { printed = true; win.focus(); win.print(); } };
  win.addEventListener('load', () => setTimeout(printOnce, 250), { once: true });
  setTimeout(printOnce, 900);
}

export function printExamPaper(exam) {
  const questions = (exam.questions || []).map((q, i) => `
    <section class="question">
      <div class="q-head"><span>${i + 1}. ${esc(q.text)}</span><span class="marks">[${Number(q.marks) || 1} mark${Number(q.marks) === 1 ? '' : 's'}]</span></div>
      ${q.type === 'mcq' ? ['A','B','C','D'].map((key) => `<div class="option">${key}. ${esc(q.options?.[key] || '')}</div>`).join('') : `<div class="answer-lines"></div><div class="answer-lines"></div>`}
    </section>`).join('');
  const body = `
    <header class="doc-head"><div class="doc-kicker">CBE Examination</div><h1>${esc(exam.title)}</h1><div class="subline">${esc(exam.grade)} · ${esc(exam.subject)} · ${esc(exam.term)} · ${esc(exam.examType)}${exam.pathway ? ` · ${esc(exam.pathway)}` : ''}</div></header>
    <div class="meta"><div><b>Examiner:</b> ${esc(exam.examinerName || '____________________________')}</div><div><b>Date:</b> ____________________</div><div><b>Learner's name:</b> ___________________________________</div><div><b>Class / Grade:</b> ${esc(exam.grade)}</div></div>
    <div class="instructions"><b>Instructions</b><br>${(exam.instructions?.length ? exam.instructions : ['Answer all questions.','Read each question carefully.']).map(esc).join('<br>')}<br><b>Total marks: ${Number(exam.totalMarks) || (exam.questions || []).reduce((s,q)=>s+(Number(q.marks)||0),0)}</b></div>
    ${questions}
    <div class="page-foot"><span>${esc(exam.title)}</span><span>End of examination</span></div>`;
  printHtml(`${exam.title} - Examination Paper`, body);
}

export function printAnswerSheet(exam) {
  const questions = (exam.questions || []).map((q, i) => `
    <section class="key-item">
      <h3>Question ${i + 1} <span class="marks">· ${Number(q.marks) || 1} mark${Number(q.marks) === 1 ? '' : 's'}</span></h3>
      <p><span class="key-label">Question:</span> ${esc(q.text)}</p>
      ${q.type === 'mcq' ? `<p><span class="key-label">Correct answer:</span> ${esc(q.answer)}</p>` : `<p><span class="key-label">Expected answer:</span> ${esc(q.answer || 'Use the marking guidance below.')}</p>`}
      <p><span class="key-label">Marking guide:</span> ${esc(q.markingGuide || 'Award marks for accurate, relevant responses that demonstrate the required understanding.')}</p>
      <p><span class="key-label">Topic:</span> ${esc(q.topic || '—')} &nbsp; <span class="key-label">Difficulty:</span> ${esc(q.difficulty || exam.difficulty || '—')}</p>
    </section>`).join('');
  const bands = markRanges(exam.totalMarks || 1).map((b) => `<tr><td><b>${b.code}</b></td><td>${b.label}</td><td>${b.min}–${b.max}%</td><td>${b.possible ? `${b.minMark}–${b.maxMark}` : 'No whole-mark score'}</td><td>${b.points}</td></tr>`).join('');
  const body = `
    <header class="doc-head"><div class="doc-kicker">Confidential · Answers & Scoring Guide</div><h1>${esc(exam.title)}</h1><div class="subline">${esc(exam.grade)} · ${esc(exam.subject)} · ${esc(exam.term)} · ${esc(exam.examType)}${exam.pathway ? ` · ${esc(exam.pathway)}` : ''}</div></header>
    <div class="meta"><div><b>Examiner:</b> ${esc(exam.examinerName || '—')}</div><div><b>Total possible marks:</b> ${Number(exam.totalMarks) || 0}</div><div><b>Learner's name:</b> ___________________________________</div><div><b>Marks obtained:</b> __________ / ${Number(exam.totalMarks) || 0}</div></div>
    <div class="instructions"><b>How to use this answer sheet</b><br>Use the answer and marking guide to mark each response. Award only the marks supported by the learner's answer. For open-ended questions, accept other correct answers that demonstrate the intended learning. Record the learner's marks and use the achievement guide below.</div>
    <h2>Answers and detailed marking guide</h2>${questions}
    <h2>Learner's score record</h2>
    <table><thead><tr><th>Question</th><th>Maximum marks</th><th>Marks awarded</th><th>Parent / examiner notes</th></tr></thead><tbody>${(exam.questions || []).map((q,i)=>`<tr><td>${i+1}</td><td>${Number(q.marks)||1}</td><td></td><td></td></tr>`).join('')}<tr><th>Total</th><th>${Number(exam.totalMarks)||0}</th><th></th><th></th></tr></tbody></table>
    <div class="meta"><div><b>Percentage:</b> __________ %</div><div><b>Achievement level:</b> __________</div><div><b>Achievement points:</b> ______ / 8</div><div><b>Date marked:</b> __________________</div></div>
    <h2>CBE achievement marking guide</h2>
    <p class="grading-note">The following KJSEA eight-band percentage reference is included as a guide. Mark ranges are recalculated for this examination's total. The score is mapped using the nearest whole-number percentage. Use applicable school or assessment policy where it differs.</p>
    <table><thead><tr><th>Code</th><th>Achievement descriptor</th><th>Percentage</th><th>Marks for this paper</th><th>Points</th></tr></thead><tbody>${bands}</tbody></table>
    <p class="grading-note">Achievement levels: EE = Exceeding Expectations; ME = Meeting Expectations; AE = Approaching Expectations; BE = Below Expectations.</p>
    <div class="signature"><div>Parent / Examiner signature</div><div>Date</div></div>
    <div class="page-foot"><span>${esc(exam.title)} · Answer sheet</span><span>Keep this document separate from the learner's question paper</span></div>`;
  printHtml(`${exam.title} - Answer Sheet and Marking Guide`, body);
}
