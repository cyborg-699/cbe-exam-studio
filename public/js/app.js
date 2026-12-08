import { api, login, currentUser, logout } from './api.js';
import { $, esc, toast, formDataObject } from './helpers.js';
import { printExamPaper, printAnswerSheet } from './pdf.js';

const root = $('#app');
const state = { user: null, config: {}, route: 'request', tab: 'requests', requests: [], exams: [], currentExam: null, trackResult: null };
const GRADES = ['PP1','PP2',...Array.from({length:12},(_,i)=>`Grade ${i+1}`)];
const SUBJECTS = ['Mathematics','English','Kiswahili','Environmental Activities','Science and Technology','Agriculture and Nutrition','Social Studies','Religious Education','Creative Arts','Physical Education','Integrated Science','Pre-Technical Studies','Business Studies','Computer Science','Core Mathematics','Biology','Chemistry','Physics','Geography','History and Citizenship','Christian Religious Education','Islamic Religious Education','Music and Dance','Sports and Recreation'];
const TERMS = ['Term 1','Term 2','Term 3'];
const EXAM_TYPES = ['Opening Exam','Midterm Exam','End Term Exam','Revision Assessment','Topical Assessment'];
const LEVELS = ['Very Easy','Easy','Medium','Hard','Very Hard'];

function options(items, selected='') { return items.map(v=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(v)}</option>`).join(''); }
function pageHead(kicker,title,desc='') { return `<div class="page-head"><p class="eyebrow">${esc(kicker)}</p><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>`; }
function setNav() { document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===state.route || (state.route==='admin'&&a.dataset.nav==='admin-login'))); }
function go(route) { state.route=route; location.hash=route; render(); }
function positions(value) {
  const out=new Set();
  String(value||'').split(/[\s,;]+/).filter(Boolean).forEach(part=>{
    const range=part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if(range){let a=Number(range[1]),b=Number(range[2]);for(let n=Math.min(a,b);n<=Math.max(a,b)&&out.size<100;n++)out.add(n);}
    else {const n=Number(part);if(Number.isInteger(n)&&n>0)out.add(n);}
  });
  return [...out].sort((a,b)=>a-b);
}
function openWhatsApp(message) {
  const number=String(state.config.whatsappNumber||'').replace(/\D/g,'');
  if(!number){toast('WhatsApp number is not configured by the administrator.','error');return;}
  window.open(`https://wa.me/${number}?text=${encodeURIComponent(message)}`,'_blank','noopener');
}
function showCustomerForm() {
  root.innerHTML=`${pageHead('Customer portal','Request an examination','Choose the examination details. You will receive a private request code and contact the studio on WhatsApp to arrange payment.')}<section class="card">
    <form id="customerRequestForm"><div class="form-grid">
      <div class="field"><label>Your name *</label><input name="customerName" required maxlength="120" placeholder="Your name"></div>
      <div class="field"><label>Phone / WhatsApp *</label><input name="customerPhone" required maxlength="40" placeholder="07XX XXX XXX"></div>
      <div class="field"><label>Grade *</label><select name="grade" required>${options(GRADES,'Grade 6')}</select></div>
      <div class="field"><label>Learning area *</label><input name="subject" list="subjects" required placeholder="e.g. Mathematics"><datalist id="subjects">${options(SUBJECTS)}</datalist></div>
      <div class="field"><label>Senior School pathway (optional)</label><select name="pathway"><option value="">Not applicable</option><option>STEM</option><option>Social Sciences</option><option>Arts & Sports Science</option></select></div>
      <div class="field"><label>Term</label><select name="term">${options(TERMS,'Term 1')}</select></div>
      <div class="field"><label>Examination type</label><select name="examType">${options(EXAM_TYPES,'End Term Exam')}</select></div>
      <div class="field"><label>Difficulty</label><select name="difficulty">${options(LEVELS,'Medium')}</select></div>
      <div class="field"><label>Number of questions</label><input name="numberOfQuestions" type="number" min="1" max="100" value="20"></div>
      <div class="field"><label>Answer format</label><select name="answerFormat"><option value="both">Both A–D and written</option><option value="mcq">A–D only</option><option value="written">Written only</option></select></div>
      <div class="field"><label>MCQ question numbers</label><input name="mcqPositionsText" value="1-10" placeholder="e.g. 1-10, 13, 15"><span class="help">Used only for a mixed paper. Enter question numbers or ranges.</span></div>
      <div class="field full"><label>Topics / strands / sub-strands</label><textarea name="topicsText" placeholder="Fractions, decimals, measurement..."></textarea></div>
      <div class="field"><label>Syllabus coverage</label><input name="syllabusCoverage" placeholder="e.g. Term 2 coverage"></div>
      <div class="field"><label>Examiner name (optional)</label><input name="examinerName" placeholder="Examiner's name"></div>
    </div><div class="actions"><button class="btn primary" type="submit">Submit examination request</button><button class="btn" type="reset">Clear form</button></div></form>
    <div class="notice">Your examination is not released immediately. Contact the studio on WhatsApp to arrange payment. The administrator will prepare and approve your documents.</div>
  </section>`;
}
function showTrack() {
  root.innerHTML=`${pageHead('Customer portal','Track your request','Enter the request code and private access key you received when submitting your request.')}<section class="card" style="max-width:560px">
    <form id="trackForm" class="stack"><div class="field"><label>Request code</label><input name="requestCode" required placeholder="CES-2026-ABC123" value="${esc(sessionStorage.getItem('cbeLastCode')||'')}"></div><div class="field"><label>Private access key</label><input name="accessKey" required placeholder="Paste your access key" value="${esc(sessionStorage.getItem('cbeLastKey')||'')}"></div><button class="btn primary" type="submit">Check request</button></form>
    <div id="trackResult"></div>
  </section>`;
}
function renderTracked(data) {
  const req=data.request, exam=data.exam;
  const area=$('#trackResult'); if(!area)return;
  if(!exam){
    area.innerHTML=`<div class="notice warning"><b>${esc(req.status.replaceAll('_',' '))}</b><br>Your examination is not available yet. Contact the studio on WhatsApp if you need an update.</div><p class="meta">${esc(req.grade)} · ${esc(req.subject)} · ${esc(req.term||'')} · ${esc(req.examType||'')}</p><button class="btn secondary" id="trackWhatsApp">Contact on WhatsApp</button>`;
    $('#trackWhatsApp')?.addEventListener('click',()=>openWhatsApp(`Hello, I am following up on request ${req.requestCode}.`));
    return;
  }
  area.innerHTML=`<div class="notice"><b>Your examination is ready.</b><br>${esc(exam.title)}</div><p class="meta">${esc(exam.grade)} · ${esc(exam.subject)} · ${exam.numberOfQuestions} questions · ${exam.totalMarks} marks</p><div class="actions"><button class="btn primary" id="customerPrintExam">Print / save examination PDF</button><button class="btn secondary" id="customerPrintAnswers">Print / save answer sheet PDF</button></div><p class="help">The answer sheet contains answers, marking guidance and the CBE scoring bands. Download both documents before going offline.</p>`;
  $('#customerPrintExam')?.addEventListener('click',()=>printExamPaper(exam));
  $('#customerPrintAnswers')?.addEventListener('click',()=>printAnswerSheet(exam));
}
function showAdminLogin() {
  root.innerHTML=`${pageHead('Private workspace','Administrator login','Sign in to manage customer requests and examinations.')}<section class="card" style="max-width:480px"><form id="adminLoginForm" class="stack"><div class="field"><label>Email</label><input name="email" type="email" required placeholder="Administrator email"></div><div class="field"><label>Password</label><input name="password" type="password" required placeholder="Administrator password"></div><button class="btn primary" type="submit">Sign in</button></form><p class="help" style="margin-top:14px">Set your administrator email and password in the server .env file.</p></section>`;
}
function showAdminShell() {
  root.innerHTML=`<div class="admin-head"><div>${pageHead('Administrator portal','Manage examinations','Confirm payments, prepare papers and release customer downloads.')}</div><button class="btn" data-action="logout">Sign out</button></div>
    <div class="tabs"><button data-tab="requests" class="${state.tab==='requests'?'active':''}">Requests</button><button data-tab="builder" class="${state.tab==='builder'?'active':''}">Create exam</button><button data-tab="library" class="${state.tab==='library'?'active':''}">Saved exams</button></div>
    <div id="adminContent"></div>`;
  loadAdminTab();
}
function requestCard(r) {
  const canRelease=r.paymentConfirmed&&r.examId;
  return `<article class="request"><div class="request-head"><div><h3>${esc(r.requestCode)} · ${esc(r.customerName)}</h3><div class="meta">${esc(r.grade)} · ${esc(r.subject)} · ${esc(r.term||'')} · ${esc(r.examType||'')}<br>${esc(r.customerPhone||'')} · ${r.numberOfQuestions} questions · ${esc(r.difficulty||'')}</div></div><span class="badge ${r.status==='approved'?'good':'pending'}">${esc((r.status||'pending').replaceAll('_',' '))}</span></div>
    <div class="row-actions">
      <button class="btn small" data-action="paid" data-id="${r.id}" ${r.paymentConfirmed?'disabled':''}>${r.paymentConfirmed?'Payment confirmed':'Confirm payment'}</button>
      <button class="btn small secondary" data-action="generate-request" data-id="${r.id}">${r.examId?'Regenerate exam':'Generate exam'}</button>
      <button class="btn small primary" data-action="grant" data-id="${r.id}" ${!canRelease?'disabled':''}>Allow customer download</button>
      <button class="btn small" data-action="assisted" data-id="${r.id}" ${!canRelease?'disabled':''}>I will print for customer</button>
      ${r.examId?`<button class="btn small" data-action="print-request" data-id="${r.examId}">Open PDFs</button>`:''}
      ${r.accessGranted?`<button class="btn small danger" data-action="revoke" data-id="${r.id}">Revoke access</button>`:''}
    </div></article>`;
}
function examCard(e) {
  return `<article class="exam-item"><div class="exam-head"><div><h3>${esc(e.title)}</h3><div class="meta">${esc(e.grade)} · ${esc(e.subject)} · ${e.numberOfQuestions} questions · ${e.totalMarks} marks</div></div><span class="badge">${esc(e.difficulty||'')}</span></div><div class="row-actions"><button class="btn small secondary" data-action="open-exam" data-id="${e.id}">Review</button><button class="btn small" data-action="duplicate" data-id="${e.id}">Duplicate</button><button class="btn small" data-action="print-request" data-id="${e.id}">Print PDFs</button></div></article>`;
}
async function loadAdminTab() {
  const target=$('#adminContent'); if(!target)return;
  target.innerHTML='<div class="loading">Loading…</div>';
  try {
    if(state.tab==='requests'){
      const [stats,requests]=await Promise.all([api('/admin/overview'),api('/admin/requests')]);
      state.requests=requests;
      target.innerHTML=`<div class="grid"><div class="stat"><b>${stats.requests}</b><span>Total requests</span></div><div class="stat"><b>${stats.pendingPayment}</b><span>Awaiting payment</span></div><div class="stat"><b>${stats.approved}</b><span>Approved</span></div></div><h2 style="font-size:16px;margin:20px 0 8px">Customer requests</h2>${requests.length?requests.map(requestCard).join(''):'<div class="empty">No requests yet.</div>'}`;
    } else if(state.tab==='builder'){
      target.innerHTML=builderForm()+(state.currentExam?reviewMarkup(state.currentExam):'');
      bindReviewButtons();
    } else {
      const data=await api('/admin/exams');state.exams=data.exams||[];
      target.innerHTML=state.exams.length?state.exams.map(examCard).join(''):'<div class="empty">No saved examinations yet. Create your first exam.</div>';
    }
  } catch(e){target.innerHTML=`<div class="notice warning">${esc(e.message)}</div>`;}
}
function builderForm() {
  const e=state.currentExam;
  return `<section class="card"><h2>Create a new examination</h2><p class="subtle">Keep the details simple. Review every generated question before printing.</p>
    <form id="examBuilderForm"><div class="form-grid">
      <div class="field"><label>Grade</label><select name="grade">${options(GRADES,e?.grade||'Grade 6')}</select></div>
      <div class="field"><label>Learning area</label><input name="subject" list="builderSubjects" required value="${esc(e?.subject||'Mathematics')}"><datalist id="builderSubjects">${options(SUBJECTS)}</datalist></div>
      <div class="field"><label>Senior School pathway (optional)</label><select name="pathway"><option value="">Not applicable</option>${['STEM','Social Sciences','Arts & Sports Science'].map(v=>`<option ${e?.pathway===v?'selected':''}>${v}</option>`).join('')}</select></div>
      <div class="field"><label>Term</label><select name="term">${options(TERMS,e?.term||'Term 1')}</select></div>
      <div class="field"><label>Exam type</label><select name="examType">${options(EXAM_TYPES,e?.examType||'End Term Exam')}</select></div>
      <div class="field"><label>Difficulty</label><select name="difficulty">${options(LEVELS,e?.difficulty||'Medium')}</select></div>
      <div class="field"><label>Number of questions</label><input name="numberOfQuestions" type="number" min="1" max="100" value="${e?.numberOfQuestions||20}"></div>
      <div class="field"><label>Answer format</label><select name="answerFormat"><option value="both">Both A–D and written</option><option value="mcq">A–D only</option><option value="written">Written only</option></select></div>
      <div class="field"><label>MCQ question numbers</label><input name="mcqPositionsText" value="1-10" placeholder="e.g. 1-10, 13"></div>
      <div class="field"><label>Marks per question</label><input name="marksPerQuestion" type="number" min="1" max="20" value="1"></div>
      <div class="field"><label>Examiner name</label><input name="examinerName" value="${esc(e?.examinerName||'')}" placeholder="Examiner's name"></div>
      <div class="field full"><label>Topics / strands</label><textarea name="topicsText" placeholder="Fractions, decimals, measurement...">${esc(e?.questions?.map(q=>q.topic).filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(', ')||'')}</textarea></div>
      <div class="field full"><label>Syllabus coverage</label><input name="syllabusCoverage" value="${esc(e?.syllabusCoverage||'')}" placeholder="e.g. Term 2 strands"></div>
    </div><div class="actions"><button class="btn primary" type="submit">Generate examination</button><button class="btn" type="button" id="clearDraft">Clear</button></div></form>
    ${state.config.aiConfigured?'':'<div class="notice warning">AI is not connected. The system will use basic editable starter templates until an OpenAI API key is added to the server .env file.</div>'}</section>`;
}
function reviewMarkup(exam) {
  return `<section class="card" id="reviewArea"><div class="exam-head"><div><p class="eyebrow">Review draft</p><h2>${esc(exam.title)}</h2><div class="meta">${esc(exam.grade)} · ${esc(exam.subject)} · ${exam.questions.length} questions · ${exam.totalMarks} marks</div></div><span class="badge good">Saved draft</span></div>
    <div class="actions"><button class="btn primary" id="saveExam">Save changes</button><button class="btn secondary" id="printExam">Print examination PDF</button><button class="btn secondary" id="printAnswers">Print answer sheet PDF</button></div>
    ${exam.questions.map((q,i)=>`<article class="question" data-q="${i}"><h3>Question ${i+1} · ${q.type==='mcq'?'Multiple choice':'Written'} · ${q.marks} mark(s)</h3>
      <div class="field"><label>Question</label><textarea data-field="text">${esc(q.text)}</textarea></div>
      ${q.type==='mcq'?`<div class="option-grid">${['A','B','C','D'].map(k=>`<div class="field"><label>Option ${k}</label><input data-option="${k}" value="${esc(q.options?.[k]||'')}"></div>`).join('')}</div>`:''}
      <div class="field"><label>Correct / expected answer</label><textarea data-field="answer">${esc(q.answer||'')}</textarea></div>
      <div class="field"><label>Marking guidance</label><textarea data-field="markingGuide">${esc(q.markingGuide||'')}</textarea></div>
      <div class="form-grid"><div class="field"><label>Topic</label><input data-field="topic" value="${esc(q.topic||'')}"></div><div class="field"><label>Marks</label><input data-field="marks" type="number" min="1" max="50" value="${q.marks}"></div></div>
      <div class="question-actions"><button class="btn small danger" data-action="delete-question" data-index="${i}">Remove question</button></div>
    </article>`).join('')}
    <div class="actions"><button class="btn primary" id="saveExamBottom">Save changes</button><button class="btn secondary" id="printExamBottom">Print exam PDF</button><button class="btn secondary" id="printAnswersBottom">Print answer sheet PDF</button></div>
    <p class="help">The answer sheet contains answers, written marking guidance, score record and the calculated EE1–BE2 marks guide.</p></section>`;
}
function collectExam() {
  const exam=structuredClone(state.currentExam);
  document.querySelectorAll('#reviewArea [data-q]').forEach(card=>{
    const i=Number(card.dataset.q),q=exam.questions[i];if(!q)return;
    card.querySelectorAll('[data-field]').forEach(el=>{const key=el.dataset.field;q[key]=key==='marks'?Math.max(1,Number(el.value)||1):el.value.trim();});
    card.querySelectorAll('[data-option]').forEach(el=>{q.options||={};q.options[el.dataset.option]=el.value.trim();});
  });
  exam.totalMarks=exam.questions.reduce((s,q)=>s+(Number(q.marks)||1),0);exam.numberOfQuestions=exam.questions.length;
  return exam;
}
function bindReviewButtons(){
  const save=async()=>{try{const exam=collectExam();const data=await api(`/admin/exams/${exam.id}`,{method:'PUT',body:exam});state.currentExam=data.exam;toast('Changes saved.');await loadAdminTab();}catch(e){toast(e.message,'error');}};
  ['saveExam','saveExamBottom'].forEach(id=>$('#'+id)?.addEventListener('click',save));
  ['printExam','printExamBottom'].forEach(id=>$('#'+id)?.addEventListener('click',()=>{try{printExamPaper(collectExam());}catch(e){toast(e.message,'error');}}));
  ['printAnswers','printAnswersBottom'].forEach(id=>$('#'+id)?.addEventListener('click',()=>{try{printAnswerSheet(collectExam());}catch(e){toast(e.message,'error');}}));
}
async function handleAction(btn){
  const action=btn.dataset.action,id=btn.dataset.id;
  try{
    if(action==='logout'){logout();state.user=null;state.currentExam=null;go('request');return;}
    if(action==='paid'){await api(`/admin/requests/${id}`,{method:'PATCH',body:{paymentConfirmed:true}});toast('Payment confirmed.');await loadAdminTab();}
    else if(action==='generate-request'){const result=await api(`/admin/requests/${id}/generate`,{method:'POST',body:{}});state.currentExam=result.exam;state.tab='builder';showAdminShell();toast('Exam generated. Review it before releasing it.');}
    else if(action==='grant'){await api(`/admin/requests/${id}`,{method:'PATCH',body:{paymentConfirmed:true,status:'approved',deliveryMode:'customer-download',accessGranted:true}});toast('Customer download access granted.');await loadAdminTab();}
    else if(action==='assisted'){await api(`/admin/requests/${id}`,{method:'PATCH',body:{paymentConfirmed:true,status:'approved',deliveryMode:'assisted',accessGranted:false}});toast('Marked for assisted delivery.');await loadAdminTab();}
    else if(action==='revoke'){await api(`/admin/requests/${id}`,{method:'PATCH',body:{accessGranted:false}});toast('Access revoked.');await loadAdminTab();}
    else if(action==='print-request'){const result=await api(`/admin/exams/${id}`);state.currentExam=result.exam;state.tab='builder';showAdminShell();toast('Use the two separate print buttons in the review panel.');}
    else if(action==='open-exam'){const result=await api(`/admin/exams/${id}`);state.currentExam=result.exam;state.tab='builder';showAdminShell();}
    else if(action==='duplicate'){await api(`/admin/exams/${id}/duplicate`,{method:'POST',body:{}});toast('Exam duplicated.');await loadAdminTab();}
    else if(action==='delete-question'){state.currentExam=collectExam();state.currentExam.questions.splice(Number(btn.dataset.index),1);state.currentExam.questions.forEach((q,i)=>q.number=i+1);state.currentExam.totalMarks=state.currentExam.questions.reduce((s,q)=>s+q.marks,0);await loadAdminTab();}
  }catch(e){toast(e.message,'error');}
}
async function submitForm(form){
  const data=formDataObject(form);
  try{
    if(form.id==='customerRequestForm'){
      data.numberOfQuestions=Number(data.numberOfQuestions||20);data.topics=data.topicsText.split(/[\n,;]/).map(x=>x.trim()).filter(Boolean);delete data.topicsText;
      data.mcqPositions=positions(data.mcqPositionsText);delete data.mcqPositionsText;
      const result=await api('/requests',{method:'POST',body:data});sessionStorage.setItem('cbeLastCode',result.requestCode);sessionStorage.setItem('cbeLastKey',result.accessKey);
      const wa=`Hello, I have submitted an examination request.\nRequest code: ${result.requestCode}\nGrade: ${data.grade}\nSubject: ${data.subject}\nPlease let me know how to pay.`;
      root.innerHTML=`${pageHead('Request submitted','Your request has been received','Keep the request code and private access key. You will need both to track your order.')}<section class="card"><p><b>Request code</b></p><div class="codebox">${esc(result.requestCode)}</div><p style="margin-top:12px"><b>Private access key</b></p><div class="codebox">${esc(result.accessKey)}</div><div class="actions"><button class="btn" id="copyRequest">Copy details</button><button class="btn primary" id="contactWhatsApp">Contact on WhatsApp</button><button class="btn secondary" data-go="track">Track request</button></div><div class="notice warning">Save these details. The access key is shown only once.</div></section>`;
      $('#copyRequest')?.addEventListener('click',()=>navigator.clipboard?.writeText(`Request: ${result.requestCode}\nAccess key: ${result.accessKey}`));
      $('#contactWhatsApp')?.addEventListener('click',()=>openWhatsApp(wa));
      toast('Request submitted.');
    } else if(form.id==='trackForm'){
      const result=await api('/requests/track',{method:'POST',body:data});state.trackResult=result;sessionStorage.setItem('cbeLastCode',data.requestCode);sessionStorage.setItem('cbeLastKey',data.accessKey);renderTracked(result);
    } else if(form.id==='adminLoginForm'){
      state.user=await login(data.email,data.password);if(state.user.role!=='admin'){logout();state.user=null;throw new Error('This account is not an administrator.');}state.tab='requests';go('admin');toast('Welcome back.');
    } else if(form.id==='examBuilderForm'){
      data.numberOfQuestions=Number(data.numberOfQuestions||20);data.marksPerQuestion=Number(data.marksPerQuestion||1);data.topics=data.topicsText.split(/[\n,;]/).map(x=>x.trim()).filter(Boolean);data.mcqPositions=positions(data.mcqPositionsText);delete data.topicsText;delete data.mcqPositionsText;
      const result=await api('/admin/generate',{method:'POST',body:data});state.currentExam=result.exam;toast('Examination generated. Review the questions below.');await loadAdminTab();
    }
  }catch(e){toast(e.message,'error');}
}
async function render(){
  state.route=(location.hash.replace(/^#/,'')||'request').split('/')[0];setNav();
  if(state.route==='request')showCustomerForm();
  else if(state.route==='track')showTrack();
  else if(state.route==='admin-login'){if(state.user?.role==='admin')go('admin');else showAdminLogin();}
  else if(state.route==='admin'){if(!state.user||state.user.role!=='admin'){go('admin-login');return;}showAdminShell();}
  else {go('request');}
}
document.addEventListener('click',async e=>{
  const nav=e.target.closest('[data-go]');if(nav){go(nav.dataset.go);return;}
  const tab=e.target.closest('[data-tab]');if(tab){state.tab=tab.dataset.tab;showAdminShell();return;}
  const action=e.target.closest('[data-action]');if(action){await handleAction(action);return;}
  if(e.target.id==='clearDraft'){state.currentExam=null;await loadAdminTab();}
});
document.addEventListener('submit',async e=>{const form=e.target.closest('form');if(!form)return;if(['customerRequestForm','trackForm','adminLoginForm','examBuilderForm'].includes(form.id)){e.preventDefault();await submitForm(form);}});
window.addEventListener('hashchange',render);
async function boot(){
  $('#yearNow').textContent=new Date().getFullYear();
  try{state.config=await api('/config');}catch{toast('Cannot connect to the server. Start the app with npm start.','error');}
  state.user=await currentUser();await render();
}
boot();
