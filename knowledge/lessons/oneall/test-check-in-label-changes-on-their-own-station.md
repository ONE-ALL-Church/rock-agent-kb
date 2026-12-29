---
title: Test every change to a Next-Gen check-in label on its own station first
church: ONE&ALL Church
areas:
- check-in
- groups
added: '2026-08-12'
test_first: true
sources:
- https://community.rockrms.com/documentation/church-management/check-in/labels/intro-to-labels
- https://community.rockrms.com/documentation/church-management/check-in/configure-check-in/set-up-a-service-time
- https://community.rockrms.com/documentation/church-management/check-in/configure-check-in/set-up-areas-and-groups
---

We use a separate check-in area and kiosk for label tests, with invented families. Two questions need two tests.

**Does the station work?** Check in a few different people on the real kiosk, print on the real printer, and look at the exception list. This proves that the way from the kiosk to the printer works. It does not prove that every condition on a label is right.

**Is this change right?** For each change:

1. Copy only the label that you change. Give the copy a name that says it is a test.
2. Link the copy only to the test area. The person whom you check in does not choose the label, so look at the link of the area before you start.
3. Write down which cases you will test: only that it prints without an error, how it looks, or each condition.
4. Close the check-in app completely and start it again after a change to the links.
5. Note what you tested and what you did not.

When a test fails after the attendance was saved, keep that attendance and find the cause. Do not just check in again.

Give the clean-up, the way back, and the move to the live area a decision of their own.
