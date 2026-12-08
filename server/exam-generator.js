import { randomUUID } from 'node:crypto';

const clean = (value, fallback = '') => String(value ?? fallback).trim();
const number = (value, fallback, min, max) => Math.min(max, Math.max(min, Number(value) || fallback));

function difficultyHint(level) {
  return ({
    'Very Easy': 'Use familiar, direct recall or one-step application suitable for a learner who is beginning the topic.',
    Easy: 'Use clear foundational knowledge and one-step application.',
    Medium: 'Use a balanced mix of understanding and application in familiar contexts.',
    Hard: 'Require multi-step reasoning, interpretation or transfer to a less familiar context.',
    'Very Hard': 'Require deeper analysis, justification, synthesis or complex multi-step reasoning without going beyond the stated grade.'
  })[level] || 'Use grade-appropriate reasoning.';
}

function makeFallbackQuestion({ subject, topic, grade, difficulty, type, index, marks }) {
  const t = topic || 'the selected topic';
  const s = subject.toLowerCase();
  let text;
  let answer;
  let guide;
  let options = null;

  if (s.includes('math') || s.includes('mathemat')) {
    const patterns = [
      { q: `A learner is revising ${t}. Explain the method you would use to solve a problem involving ${t}, then give one worked example.`, a: 'A valid method with correct steps and a relevant worked example.', g: 'Award marks for identifying the correct method, showing logical steps and obtaining a correct result.' },
      { q: `Create a real-life situation that can be solved using ${t}. Solve it and show all your working.`, a: 'A suitable real-life problem with a correct solution and working.', g: 'Award marks for a relevant situation, correct mathematical representation, working and final answer.' },
      { q: `State two important rules or facts used when working with ${t}. Demonstrate one of them with an example.`, a: 'Two correct rules or facts and a correct example.', g: 'Award marks for each valid rule and the demonstrated example.' },
      { q: `A class is comparing different ways of working with ${t}. Which method would you choose for a given problem, and why?`, a: 'A mathematically sound method with a sensible explanation.', g: 'Award marks for the method, accuracy and explanation.' }
    ];
    const p = patterns[(index - 1) % patterns.length]; text = p.q; answer = p.a; guide = p.g;
    if (type === 'mcq') {
      options = { A: 'Use an appropriate mathematical method and check the result', B: 'Ignore the information in the question', C: 'Choose an operation without checking its meaning', D: 'Write an answer without showing any reasoning' };
      answer = 'A'; guide = 'Correct option: A. Award the full mark for selecting the appropriate method.';
    }
  } else if (s.includes('english') || s.includes('language') || s.includes('kiswahili')) {
    const language = s.includes('kiswahili') ? 'Kiswahili' : 'English';
    const patterns = [
      { q: `Write a short paragraph in ${language} explaining what you have learned about ${t}. Use clear sentences and relevant vocabulary.`, a: 'A coherent paragraph that accurately explains the topic using suitable vocabulary.', g: 'Assess relevance, accuracy, organization, vocabulary and language conventions.' },
      { q: `Give three key points about ${t} and explain one of them in your own words.`, a: 'Three relevant points and a clear explanation of one point.', g: 'Award marks for each accurate point and the explanation.' },
      { q: `Read the topic ${t} and create two questions that would help a classmate understand it. Provide the answers.`, a: 'Two relevant questions with accurate answers.', g: 'Award marks for relevance, clarity and correctness of each answer.' }
    ];
    const p = patterns[(index - 1) % patterns.length]; text = p.q; answer = p.a; guide = p.g;
    if (type === 'mcq') {
      options = { A: 'A response that is clear, relevant and uses correct language', B: 'A response unrelated to the topic', C: 'A response with no complete idea', D: 'A response that repeats the question only' };
      answer = 'A'; guide = 'Correct option: A. Award the full mark for selecting the clearest relevant response.';
    }
  } else {
    const patterns = [
      { q: `Describe ${t} and explain why it is important in everyday life or in the local community.`, a: `A clear, grade-appropriate explanation of ${t} with a relevant example.`, g: 'Award marks for an accurate description, explanation and relevant example.' },
      { q: `Identify three facts or features related to ${t}. Explain how one of them affects people or the environment.`, a: 'Three accurate facts or features and a valid explanation of an effect.', g: 'Award marks for each correct fact and the explanation of its effect.' },
      { q: `Suggest two practical ways learners can apply what they know about ${t} at home or in the community.`, a: 'Two realistic, safe and relevant applications.', g: 'Award marks for each relevant suggestion and its explanation.' },
      { q: `Compare two examples or situations connected to ${t}. Give one similarity and one difference.`, a: 'A valid similarity and a valid difference between relevant examples.', g: 'Award marks for an accurate comparison and clear explanation.' }
    ];
    const p = patterns[(index - 1) % patterns.length]; text = p.q; answer = p.a; guide = p.g;
    if (type === 'mcq') {
      options = { A: `A relevant explanation supported by an accurate example`, B: 'An unrelated statement without evidence', C: 'A guess that does not address the topic', D: 'A statement that contradicts the topic' };
      answer = 'A'; guide = 'Correct option: A. Award the full mark for selecting the accurate response.';
    }
  }

  return {
    id: randomUUID(), number: index, type, text, options,
    answer, markingGuide: guide, marks, topic: t, difficulty,
    learningOutcome: `Demonstrate understanding and application of ${t} at Grade ${grade}.`
  };
}

function selectQuestionTypes(config, total) {
  const format = config.answerFormat || 'both';
  if (format === 'mcq') return Array(total).fill('mcq');
  if (format === 'written') return Array(total).fill('written');
  const chosen = new Set((config.mcqPositions || []).map(Number).filter((n) => n >= 1 && n <= total));
  if (!chosen.size) {
    const target = Math.ceil(total / 2);
    for (let i = 1; i <= target; i += 1) chosen.add(i);
  }
  return Array.from({ length: total }, (_, i) => chosen.has(i + 1) ? 'mcq' : 'written');
}

async function generateWithOpenAI(config, questionTypes, total, apiKey, model) {
  const requested = questionTypes.map((type, i) => ({ number: i + 1, type, marks: number(config.marksPerQuestion, 1, 1, 20) }));
  const sourceMaterial = clean(config.sourceMaterial, 30000);
  const prompt = `Create a draft Kenyan CBE practice examination. Treat the following as a teacher-configured scope, not as a claim that you have the official KICD curriculum text. Do not invent official curriculum references.\n\nReturn ONLY valid JSON with this shape: {"title":"...","instructions":["..."],"questions":[{"number":1,"type":"mcq or written","text":"...","options":{"A":"...","B":"...","C":"...","D":"..."} or null,"answer":"...","markingGuide":"...","marks":1,"topic":"...","difficulty":"...","learningOutcome":"..."}]}.\n\nConfiguration: ${JSON.stringify({ grade: config.grade, subject: config.subject, term: config.term, examType: config.examType, pathway: config.pathway, topics: config.topics, syllabusCoverage: config.syllabusCoverage, difficulty: config.difficulty, examinerName: config.examinerName, questionTypes: requested, numberOfQuestions: total })}.\n\nDifficulty guidance: ${difficultyHint(config.difficulty)}\nMake all questions age-appropriate, clear, original and answerable. Keep every MCQ to exactly four plausible options A-D and one unambiguous correct answer. Written answers must have a useful marking guide with mark allocation. Distribute questions across the supplied topics where possible. Avoid claiming that any question is an official KNEC paper. ${sourceMaterial ? `Use this imported material only to identify themes and learning points; create fresh original questions rather than reproducing the source wording. Imported source extract:\n${sourceMaterial}` : ''}`;
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: prompt })
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`AI service error (${response.status}): ${message.slice(0, 500)}`);
  }
  const payload = await response.json();
  const text = payload.output_text || payload.output?.flatMap((item) => item.content || []).find((part) => part.type === 'output_text')?.text;
  if (!text) throw new Error('The AI service returned no text output.');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The AI response was not valid JSON.');
  const parsed = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(parsed.questions) || parsed.questions.length !== total) throw new Error('The AI response did not include the requested number of questions.');
  return parsed;
}

export async function generateExam(config, { apiKey, model } = {}) {
  const total = number(config.numberOfQuestions, 10, 1, 100);
  const grade = clean(config.grade, 'Grade 6');
  const subject = clean(config.subject, 'Mathematics');
  const topics = Array.isArray(config.topics) && config.topics.length ? config.topics.map((v) => clean(v)).filter(Boolean) : [clean(config.topic, subject)];
  const safeConfig = { ...config, grade, subject, topics, difficulty: clean(config.difficulty, 'Medium') };
  const questionTypes = selectQuestionTypes(safeConfig, total);
  let generated;
  let source = 'local-question-templates';
  if (apiKey) {
    generated = await generateWithOpenAI(safeConfig, questionTypes, total, apiKey, model || 'gpt-6.2-astra');
    source = 'openai-responses-api';
  } else {
    generated = {
      title: `${grade} ${subject} ${clean(config.term, 'Term 1')} ${clean(config.examType, 'Assessment')}`,
      instructions: ['Answer all questions.', 'Read each question carefully.', 'Show your working for written Mathematics questions.'],
      questions: questionTypes.map((type, i) => makeFallbackQuestion({
        subject, topic: topics[i % topics.length], grade, difficulty: safeConfig.difficulty,
        type, index: i + 1, marks: number(config.marksPerQuestion, 1, 1, 20)
      }))
    };
  }
  const questions = generated.questions.map((q, i) => ({
    id: q.id || randomUUID(), number: i + 1,
    type: q.type === 'mcq' ? 'mcq' : 'written',
    text: clean(q.text, `Question ${i + 1}`),
    options: q.type === 'mcq' ? (q.options || { A: '', B: '', C: '', D: '' }) : null,
    answer: clean(q.answer), markingGuide: clean(q.markingGuide),
    marks: number(q.marks, number(config.marksPerQuestion, 1, 1, 20), 1, 50),
    topic: clean(q.topic, topics[i % topics.length]), difficulty: clean(q.difficulty, safeConfig.difficulty),
    learningOutcome: clean(q.learningOutcome)
  }));
  const totalMarks = questions.reduce((sum, q) => sum + q.marks, 0);
  return {
    id: randomUUID(), title: clean(generated.title, `${grade} ${subject} Examination`),
    examinerName: clean(config.examinerName), grade, subject,
    term: clean(config.term, 'Term 1'), examType: clean(config.examType, 'End Term'), pathway: clean(config.pathway),
    syllabusCoverage: clean(config.syllabusCoverage, 'Selected topics'),
    difficulty: safeConfig.difficulty, answerFormat: clean(config.answerFormat, 'both'),
    numberOfQuestions: questions.length, totalMarks, instructions: generated.instructions || [],
    questions, source, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    notes: source === 'local-question-templates' ? 'Generated with built-in editable templates. Configure OPENAI_API_KEY for AI-generated question drafts.' : 'AI-generated draft: review every question and answer before release.'
  };
}
