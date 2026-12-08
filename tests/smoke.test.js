import test from 'node:test';
import assert from 'node:assert/strict';
import { generateExam } from '../server/exam-generator.js';
import { markRanges, gradeScore } from '../server/grading.js';

test('CBE/KJSEA 200-mark guide matches the expected integer ranges', () => {
  const ranges = markRanges(200);
  const byCode = Object.fromEntries(ranges.map((item) => [item.code, item]));
  assert.deepEqual([byCode.BE2.minMark, byCode.BE2.maxMark], [0, 20]);
  assert.deepEqual([byCode.BE1.minMark, byCode.BE1.maxMark], [21, 40]);
  assert.deepEqual([byCode.EE1.minMark, byCode.EE1.maxMark], [179, 200]);
});

test('every whole-number mark belongs to exactly one band for common totals', () => {
  for (const total of [20, 50, 80, 100, 150, 200]) {
    const ranges = markRanges(total);
    for (let score = 0; score <= total; score += 1) {
      const count = ranges.filter((band) => band.possible && score >= band.minMark && score <= band.maxMark).length;
      assert.equal(count, 1, `score ${score}/${total} must appear in one band`);
    }
  }
});

test('gradeScore maps 20 out of 200 to BE2', () => {
  assert.equal(gradeScore(20, 200).code, 'BE2');
  assert.equal(gradeScore(179, 200).code, 'EE1');
});

test('local generator respects question count and selected A-D positions', async () => {
  const exam = await generateExam({
    grade: 'Grade 6', subject: 'Mathematics', term: 'Term 2', examType: 'Midterm Exam',
    difficulty: 'Medium', numberOfQuestions: 5, answerFormat: 'both',
    mcqPositions: [1, 3], topics: ['Fractions', 'Decimals'], marksPerQuestion: 2
  });
  assert.equal(exam.questions.length, 5);
  assert.deepEqual(exam.questions.map((q) => q.type), ['mcq', 'written', 'mcq', 'written', 'written']);
  assert.equal(exam.totalMarks, 10);
});


import { sourceAccessPolicy, extractQuestionCandidates } from '../server/website-scanner.js';

test('website scanner blocks Scribd automated access', () => {
  const result = sourceAccessPolicy('www.scribd.com', 'scribd.com');
  assert.equal(result.allowed, false);
  assert.match(result.reason, /prohibit automated/i);
});

test('commercial / institutional sources require explicit domain authorization', () => {
  assert.equal(sourceAccessPolicy('www.easyelimu.com').allowed, false);
  assert.equal(sourceAccessPolicy('knec.ac.ke').allowed, false);
  assert.equal(sourceAccessPolicy('quizmaster.co.ke').allowed, false);
  assert.equal(sourceAccessPolicy('easyelimu.com', 'easyelimu.com').allowed, true);
});

test('question candidate extraction finds numbered and question-mark lines', () => {
  const found = extractQuestionCandidates(`
1. What is a fraction?
A. A part of a whole
B. A whole number
2) Calculate 12 + 8.
Explain your method.
`);
  assert.equal(found.length, 2);
  assert.match(found[0], /What is a fraction/);
  assert.match(found[1], /Calculate 12/);
});
