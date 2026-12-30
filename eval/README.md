# How the search is measured

A search looks good to the person who built it. These numbers come from people and programs who did not.

## The questions

Helpers wrote all questions without seeing this knowledge base: how-to questions, symptoms, bugs, Lava, the data model, ideas, and recipes, in the words of church staff and of developers. Some have nothing to do with Rock.

`questions.jsonl` has two sets:

- **`test`**, 68 questions, for a final comparison only. Nobody looks at them while tuning.
- **`dev`**, for practice. Settings are tuned on these, and missing answers are found with them.

A third set of 80 questions was written when the work was done, compared once, and then moved to `dev` (`n001` and up). For a new honest number, have new questions written. Old ones are used up.

## The grades

`grades.jsonl` holds a grade for each question and record. Judges saw a question and a shuffled list of records, and did not know which version had found which record. Where two judges graded the same record, they gave the same grade or were one apart.

| Grade | Meaning |
| --- | --- |
| 3 | Answers the question, or its main part |
| 2 | Clearly useful, or leads to exactly the right place |
| 1 | Same topic, but does not help |
| 0 | Not related, or misleading |

## The result

December 2026, first version against this one. Each version gave five results per question, and all of them were graded together.

| Questions that nobody had tuned on | First version | This version |
| --- | --- | --- |
| **Finished version, 74 new questions about Rock** | | |
| A useful record in the first three | 32% | **77%** |
| A useful record in the first five | 38% | **80%** |
| A direct answer in the first three | 5% | **30%** |
| Records among the first five that have nothing to do with the question | 56% | **22%** |
| nDCG of the first five | 0.329 | **0.753** |
| **Earlier version, 62 questions of the `test` set** | | |
| A useful record in the first three | 35% | **63%** |
| nDCG of the first five | 0.335 | **0.677** |

With 95% certainty, the gain on the new questions is between 31 and 58 points. This version was better on 45 of them, worse on 5, and the same on 24.

The two comparisons differ because the work went on between them: two reviews, better reading of versions and names, and 15 answers to everyday problems. After the second comparison, four more answers were added for questions that had none. They are not part of the numbers.

Weakest groups: recipes that nobody has shared yet, and bugs (56%). For about one question in eight, no record in either version helps. There the content is missing, not the search.

Off-topic questions: the search says "no clear answer" for 42 of 45. It also says so for about one in ten of the questions that do have a useful record.

A search takes about 5 ms.

## Use it

```
npm run build
npm run score              # the practice questions
npm run score -- --list    # one line per question
npm run score -- --gate    # fails when the search got clearly worse. Every pull request runs this
```

A result without a grade counts as useless in the first numbers, so a change that finds new records can score lower than it deserves. The lines "graded results only" leave such results out, and the gate uses those. Have the new records graded before you decide.

Use `npm run score -- test` only for a final comparison. After the test questions have been used to decide something, they are practice questions, and new ones are needed.
