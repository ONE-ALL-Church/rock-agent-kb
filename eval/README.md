# How the search is measured

A search looks good to the person who built it. These numbers come from people and programs who did not.

## The questions

`questions.jsonl` has 170 questions that a helper wrote without seeing this knowledge base: how-to questions, symptoms, bugs, Lava, the data model, ideas, and recipes, in the words of church staff and of developers. 15 of them have nothing to do with Rock.

They are split once:

- **`dev`**, 102 questions, for practice. Settings are tuned on these. 30 more off-topic questions (`x001` and up) were added later to set the limit for "no clear answer".
- **`test`**, 68 questions, for the final comparison only. Nobody looks at them while tuning.

## The grades

`grades.jsonl` holds a grade for each question and record. Judges saw a question and a shuffled list of records, and did not know which system had found which record.

| Grade | Meaning |
| --- | --- |
| 3 | Answers the question, or its main part |
| 2 | Clearly useful, or leads to exactly the right place |
| 1 | Same topic, but does not help |
| 0 | Not related, or misleading |

## The result

December 2026, first version against this one. Both had the same five places per question, and all 1,550 results were graded in one round.

| | First version | This version |
| --- | --- | --- |
| **Test questions (62 about Rock, never used for tuning)** | | |
| A useful record in the first three | 35% | **63%** |
| A useful record in the first five | 42% | **71%** |
| A direct answer in the first three | 10% | **24%** |
| Useless records among the first five | 57% | **29%** |
| nDCG of the first five | 0.335 | **0.677** |
| **Practice questions (93 about Rock)** | | |
| A useful record in the first three | 37% | **82%** |

With 95% certainty, the gain on the test questions is between 13 and 42 points. The practice number is higher because the search was tuned on those questions, and because some missing answers were written after looking at them. **The test number is the honest one.**

For about one question in four, no record in either version helps. There the content is missing, not the search.

After this round, two small preferences were added with the practice questions (troubleshooting parts for symptoms, step lists for "how do I"). The finished version finds a useful record in the first three for 66% of the test questions.

Off-topic questions: 37 of 39 practice questions and 5 of 6 test questions get "no clear answer". So do about 11% of the questions that do have a useful record.

A search takes about 5 ms.

## Use it

```
npm run build
npm run score              # the practice questions
npm run score -- --list    # one line per question
npm run score -- --gate    # fails when the search got clearly worse. Every pull request runs this
```

A result without a grade counts as useless. So a change that finds new records can score a little lower than it deserves. Have the new records graded before you decide.

Use `npm run score -- test` only for a final comparison. After the test questions have been used to decide something, they are practice questions, and new ones are needed.
