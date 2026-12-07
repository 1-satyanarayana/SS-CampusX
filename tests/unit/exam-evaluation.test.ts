import { describe, expect, it } from 'vitest';
import {
  computeSectionSubmissionSummary,
  computeSectionWiseResults,
  evaluateObjectiveAnswer,
  isStudentAnswerAttempted,
} from '../../backend/src/exam-engine/examEngine.service.js';
import { runCodeInIsolatedSandbox } from '../../backend/src/exam-engine/codeSandbox.js';
import { buildExcelBuffer, parseExcelBuffer } from '../../backend/src/utils/excel.js';
import { generateStudentTemplateExcel } from '../../backend/src/students/students.service.js';
import { parseAssessmentResultExcelRow } from '../../backend/src/results/results.routes.js';

describe('General & Technical Question Format Evaluation', () => {
  it('evaluates multiple_choice with negative marking', () => {
    const q = {
      assessment_kind: 'general' as const,
      general_type: 'multiple_choice',
      question_options: [
        { option_key: 'A', option_text: '4', is_correct: true },
        { option_key: 'B', option_text: '5', is_correct: false },
      ],
    };
    expect(evaluateObjectiveAnswer(q, { selectedKey: 'A' }, 4, 1)).toEqual({
      autoEvaluated: true,
      isCorrect: true,
      marksAwarded: 4,
    });
    expect(evaluateObjectiveAnswer(q, { selectedKey: 'B' }, 4, 1)).toEqual({
      autoEvaluated: true,
      isCorrect: false,
      marksAwarded: -1,
    });
  });

  it('evaluates multiple_select and tech_multiple_select requiring exact match', () => {
    const q = {
      assessment_kind: 'technical' as const,
      technical_type: 'tech_multiple_select',
      question_options: [
        { option_key: 'A', option_text: 'ls -la', is_correct: true },
        { option_key: 'B', option_text: 'dir', is_correct: false },
        { option_key: 'C', option_text: 'pwd', is_correct: true },
      ],
    };
    expect(evaluateObjectiveAnswer(q, { selectedKeys: ['C', 'A'] }, 5, 1).isCorrect).toBe(true);
    expect(evaluateObjectiveAnswer(q, { selectedKeys: ['A'] }, 5, 1).isCorrect).toBe(false);
  });

  it('evaluates fill_in_blank, calculation, ordering, and matching', () => {
    expect(
      evaluateObjectiveAnswer(
        {
          assessment_kind: 'general',
          general_type: 'fill_in_blank',
          correct_answer: { acceptedAnswers: ['PostgreSQL', 'Postgres'] },
        },
        { text: 'postgres' },
        2,
        0
      ).isCorrect
    ).toBe(true);

    expect(
      evaluateObjectiveAnswer(
        {
          assessment_kind: 'general',
          general_type: 'ordering',
          correct_answer: { orderedKeys: ['1', '3', '2'] },
        },
        { orderedKeys: ['1', '3', '2'] },
        3,
        0
      ).isCorrect
    ).toBe(true);

    expect(
      evaluateObjectiveAnswer(
        {
          assessment_kind: 'general',
          general_type: 'matching',
          correct_answer: { pairs: { TCP: 'Reliable', UDP: 'Fast' } },
        },
        { pairs: { TCP: 'Reliable', UDP: 'Fast' } },
        4,
        0
      ).isCorrect
    ).toBe(true);
  });

  it('routes essay and manual questions to manual grading', () => {
    const res = evaluateObjectiveAnswer(
      {
        assessment_kind: 'general',
        general_type: 'essay',
        requires_manual_grading: true,
      },
      { text: 'Detailed explanation...' },
      10,
      0
    );
    expect(res.autoEvaluated).toBe(false);
    expect(res.isCorrect).toBeNull();
  });
});

describe('Isolated Code & SQL Sandbox Execution', () => {
  it('executes SQL queries inside ephemeral WASM SQLite sandbox', async () => {
    const res = await runCodeInIsolatedSandbox({
      language: 'sql',
      code: 'SELECT name FROM students WHERE marks >= 90 ORDER BY name;',
      testCases: [
        {
          input: '',
          sqlSetup:
            "CREATE TABLE students(name TEXT, marks INT); INSERT INTO students VALUES ('Aarav', 95), ('Diya', 80), ('Riya', 92);",
          expectedOutput: 'name\nAarav\nRiya',
        },
      ],
    });
    expect(res.executed).toBe(true);
    expect(res.passedCount).toBe(1);
    expect(res.results[0].passed).toBe(true);
  });

  it('blocks disallowed SQL statements like ATTACH/PRAGMA', async () => {
    const res = await runCodeInIsolatedSandbox({
      language: 'sql',
      code: 'ATTACH DATABASE "/etc/passwd" AS pwn;',
      testCases: [{ input: '', expectedOutput: '' }],
    });
    expect(res.executed).toBe(false);
    expect(res.results[0].error).toContain('Disallowed SQL');
  });

  it('executes JavaScript in an isolated child process with test cases', async () => {
    const res = await runCodeInIsolatedSandbox({
      language: 'javascript',
      code: 'const n = Number(readLine()); console.log(n * n);',
      testCases: [
        { input: '5', expectedOutput: '25' },
        { input: '9', expectedOutput: '81' },
      ],
    });
    expect(res.executed).toBe(true);
    expect(res.passedCount).toBe(2);
  });

  it('rejects code exceeding maxSubmissionBytes', async () => {
    const res = await runCodeInIsolatedSandbox({
      language: 'javascript',
      code: 'a'.repeat(5000),
      testCases: [],
      maxBytes: 1024,
    });
    expect(res.executed).toBe(false);
    expect(res.sandboxNotice).toContain('exceeds maximum allowed size');
  });
});

describe('Excel Import / Export Helpers', () => {
  it('generates and parses student Excel template cleanly', () => {
    const buf = generateStudentTemplateExcel();
    const rows = parseExcelBuffer(buf);
    expect(rows.length).toBe(3);
    expect(rows[0]['Roll Number']).toBe('22CS001');
    expect(rows[0]['User ID']).toBe('22cs001');
    expect(rows[2]['Roll Number']).toBe('22EC001');
  });

  it('round-trips arbitrary result Excel data', () => {
    const buf = buildExcelBuffer([{ 'Roll Number': '101', Marks: 98, Status: 'Pass' }], 'Results');
    const parsed = parseExcelBuffer(buf);
    expect(parsed[0]).toEqual({ 'Roll Number': '101', Marks: '98', Status: 'Pass' });
  });
});

describe('Section-Wise Submission Summary', () => {
  it('computes attempted, unattempted, and total counts per section plus overall totals', () => {
    const sections = [
      { id: 'sec-2', section_number: 2, section_name: 'Coding' },
      { id: 'sec-1', section_number: 1, section_name: 'Aptitude' },
    ];
    const questions = [
      { id: 'q1', section_id: 'sec-1' },
      { id: 'q2', section_id: 'sec-1' },
      { id: 'q3', section_id: 'sec-1' },
      { id: 'q4', section_id: 'sec-2' },
      { id: 'q5', section_id: 'sec-2' },
    ];
    const answers = [
      { assessment_question_id: 'q1', answer_payload: { selectedKey: 'A' }, is_cleared: false },
      { assessment_question_id: 'q2', answer_payload: { selectedKey: 'B' }, is_cleared: true },
      { assessment_question_id: 'q4', code_submission: 'print(1)', answer_payload: {}, is_cleared: false },
      { assessment_question_id: 'q5', code_submission: '   ', answer_payload: {}, is_cleared: false },
    ];

    const summary = computeSectionSubmissionSummary(sections, questions, answers);
    expect(summary.rows).toEqual([
      {
        sectionId: 'sec-1',
        sectionNumber: 1,
        sectionName: 'Aptitude',
        totalQuestions: 3,
        attemptedQuestions: 1,
        unattemptedQuestions: 2,
      },
      {
        sectionId: 'sec-2',
        sectionNumber: 2,
        sectionName: 'Coding',
        totalQuestions: 2,
        attemptedQuestions: 1,
        unattemptedQuestions: 1,
      },
    ]);
    expect(summary.totals).toEqual({
      totalQuestions: 5,
      attemptedQuestions: 2,
      unattemptedQuestions: 3,
    });
  });

  it('computes section-wise marks, maxMarks, and percentages cleanly', () => {
    const sections = [
      { id: 's1', section_number: 1, section_name: 'Aptitude', section_marks: 10 },
      { id: 's2', section_number: 2, section_name: 'Reasoning', section_marks: 10 },
    ];
    const questions = [
      { id: 'q1', section_id: 's1', marks_override: 4, question_bank: { marks: 1 } },
      { id: 'q2', section_id: 's1', marks_override: null, question_bank: { marks: 6 } },
      { id: 'q3', section_id: 's2', marks_override: null, question_bank: { marks: 10 } },
    ];
    const answers = [
      { assessment_question_id: 'q1', answer_payload: { selectedKey: 'A' }, marks_awarded: 4 },
      { assessment_question_id: 'q2', answer_payload: { selectedKey: 'B' }, marks_awarded: 3.5 },
      { assessment_question_id: 'q3', answer_payload: {}, is_cleared: true, marks_awarded: 5 },
    ];

    expect(computeSectionWiseResults(sections, questions, answers)).toEqual([
      {
        sectionId: 's1',
        sectionNumber: 1,
        sectionName: 'Aptitude',
        totalQuestions: 2,
        attemptedQuestions: 2,
        unattemptedQuestions: 0,
        maxMarks: 10,
        obtainedMarks: 7.5,
        percentage: 75,
      },
      {
        sectionId: 's2',
        sectionNumber: 2,
        sectionName: 'Reasoning',
        totalQuestions: 1,
        attemptedQuestions: 0,
        unattemptedQuestions: 1,
        maxMarks: 10,
        obtainedMarks: 0,
        percentage: 0,
      },
    ]);
  });

  it('detects various answer payload formats accurately', () => {
    expect(isStudentAnswerAttempted({ answer_payload: { selectedKeys: ['A', 'C'] } })).toBe(true);
    expect(isStudentAnswerAttempted({ answer_payload: { text: 'hello' } })).toBe(true);
    expect(isStudentAnswerAttempted({ answer_payload: { orderedKeys: ['1', '2'] } })).toBe(true);
    expect(isStudentAnswerAttempted({ answer_payload: { pairs: { L1: 'R1' } } })).toBe(true);
    expect(isStudentAnswerAttempted({ answer_payload: { text: '   ' } })).toBe(false);
    expect(isStudentAnswerAttempted({ answer_payload: { selectedKeys: [] } })).toBe(false);
    expect(isStudentAnswerAttempted(null)).toBe(false);
  });
});

describe('Assessment Result Excel Upload Parsing', () => {
  it('parses Roll Number, Student Marks, Total Marks and computes pass/percentage', () => {
    expect(
      parseAssessmentResultExcelRow(
        { 'Roll Number': '22CS001', 'Student Marks': 45, 'Total Marks': 50 },
        100,
        20
      )
    ).toEqual({
      ok: true,
      rollNumber: '22CS001',
      totalMarks: 50,
      obtainedMarks: 45,
      percentage: 90,
      passed: true,
    });
  });

  it('rejects marks exceeding Total Marks and skips blank mark rows', () => {
    expect(parseAssessmentResultExcelRow({ 'Roll Number': '22CS002', 'Student Marks': '' }, 100, 40)).toEqual({
      skip: true,
    });
    expect(
      parseAssessmentResultExcelRow({ 'Roll No': '22CS003', Marks: 120, 'Total Marks': 100 }, 100, 40)
    ).toEqual({
      ok: false,
      rollNumber: '22CS003',
      error: 'Student Marks (120) exceed Total Marks (100)',
    });
  });

  it('parses section-wise Excel columns, validates section max marks, and sums total marks', () => {
    const sectionsMeta = [
      { sectionId: 's1', sectionNumber: 1, sectionName: 'Aptitude', totalQuestions: 5, maxMarks: 25 },
      { sectionId: 's2', sectionNumber: 2, sectionName: 'Coding', totalQuestions: 2, maxMarks: 25 },
    ];
    expect(
      parseAssessmentResultExcelRow(
        {
          'Roll Number': '22CS010',
          'S1: Aptitude Marks': 20,
          'S2: Coding Marks': 15,
          'Total Marks': 50,
          'Student Marks': 10,
        },
        50,
        20,
        sectionsMeta
      )
    ).toEqual({
      ok: true,
      rollNumber: '22CS010',
      totalMarks: 50,
      obtainedMarks: 35,
      percentage: 70,
      passed: true,
      sectionResults: [
        {
          sectionId: 's1',
          sectionNumber: 1,
          sectionName: 'Aptitude',
          totalQuestions: 5,
          attemptedQuestions: 5,
          unattemptedQuestions: 0,
          maxMarks: 25,
          obtainedMarks: 20,
          percentage: 80,
        },
        {
          sectionId: 's2',
          sectionNumber: 2,
          sectionName: 'Coding',
          totalQuestions: 2,
          attemptedQuestions: 2,
          unattemptedQuestions: 0,
          maxMarks: 25,
          obtainedMarks: 15,
          percentage: 60,
        },
      ],
    });

    expect(
      parseAssessmentResultExcelRow(
        {
          'Roll Number': '22CS011',
          'S1: Aptitude Marks': 30,
          'S2: Coding Marks': 10,
        },
        50,
        20,
        sectionsMeta
      )
    ).toEqual({
      ok: false,
      rollNumber: '22CS011',
      error: 'S1 marks (30) exceed max marks (25)',
    });
    expect(
      parseAssessmentResultExcelRow(
        {
          'Roll Number': '369',
          Section: 'A',
          'S1: Section': '18 / 25 (72%)',
          'S2: Coding': '-',
        },
        50,
        20,
        [
          { sectionId: 's1', sectionNumber: 1, sectionName: 'Section', totalQuestions: 5, maxMarks: 25 },
          { sectionId: 's2', sectionNumber: 2, sectionName: 'Coding', totalQuestions: 2, maxMarks: 25 },
        ]
      )
    ).toEqual({
      ok: true,
      rollNumber: '369',
      totalMarks: 50,
      obtainedMarks: 18,
      percentage: 36,
      passed: false,
      sectionResults: [
        {
          sectionId: 's1',
          sectionNumber: 1,
          sectionName: 'Section',
          totalQuestions: 5,
          attemptedQuestions: 5,
          unattemptedQuestions: 0,
          maxMarks: 25,
          obtainedMarks: 18,
          percentage: 72,
        },
        {
          sectionId: 's2',
          sectionNumber: 2,
          sectionName: 'Coding',
          totalQuestions: 2,
          attemptedQuestions: 0,
          unattemptedQuestions: 2,
          maxMarks: 25,
          obtainedMarks: 0,
          percentage: 0,
        },
      ],
    });
  });
});
