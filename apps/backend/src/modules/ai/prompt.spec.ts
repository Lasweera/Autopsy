import { readAnswer } from './prompt.js';

const known = new Set(['AA-SPOF-001', 'n1']);
const answer = {
  explanation: 'One database.',
  checks: ['Is there a replica?'],
  references: ['n1'],
};

describe('model answers', () => {
  it('accepts an answer that cites what was sent', () => {
    expect(readAnswer(JSON.stringify(answer), known)).toEqual(answer);
  });

  it.each([
    'Sure! Here is the explanation.',
    JSON.stringify({ ...answer, references: ['n1', 'invented'] }),
    JSON.stringify({ ...answer, references: [] }),
    JSON.stringify({ ...answer, severity: 'LOW' }),
  ])('refuses %s', (reply) => {
    expect(readAnswer(reply, known)).toBeNull();
  });
});
