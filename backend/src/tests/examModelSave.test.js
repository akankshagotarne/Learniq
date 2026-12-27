/**
 * Saving a teacher exam runs the REAL Mongoose save hook (the other suites use a fake database, which skips hooks: a hook that a
 * Mongoose upgrade broke made every "create exam" fail while those suites stayed green). Only the final database write is replaced.
 *   node --test src/tests/examModelSave.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { Exam } = require('../models/Exam');

const newExam = (questions) => new Exam({
  title: 'Quiz', standard: 9, subject: 'Maths', durationMinutes: 10, teacher: new mongoose.Types.ObjectId(), questions,
});
const question = (marks) => ({ question: '1+1?', options: ['1', '2', '3', '4'], correctAnswer: 1, marks });

test('saving an exam computes its total marks and writes it once', async () => {
  const written = [];
  Exam.collection.insertOne = async (doc) => { written.push(doc); return { acknowledged: true, insertedId: doc._id }; };
  try {
    const exam = await newExam([question(2), question(3)]).save();
    assert.equal(exam.totalMarks, 5);
    assert.equal(written.length, 1);
    assert.equal(written[0].totalMarks, 5, 'the stored document has the computed value');
    assert.equal((await newExam([]).save()).totalMarks, 0, 'an exam without questions still saves');
  } finally { delete Exam.collection.insertOne; }
});
