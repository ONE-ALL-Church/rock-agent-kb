---
title: Find out why a check-in test kiosk is closed or offers no options, one layer at a time
church: ONE&ALL Church
areas:
- check-in
- groups
- data-views-reports
added: '2026-08-12'
test_first: true
sources:
- https://community.rockrms.com/documentation/church-management/check-in/configure-check-in/set-up-a-service-time
- https://community.rockrms.com/documentation/church-management/check-in/configure-check-in/set-up-areas-and-groups
- https://community.rockrms.com/documentation/church-management/check-in/configure-check-in/configure-settings-for-a-check-in-type
---

A kiosk that we use only for tests looked right, but it failed in two different ways. Look at the layers one by one.

**The kiosk says that it is closed.** Check the schedule:

- Does it have an occurrence now?
- How long is the event? A long time after the start does not always keep check-in open. For a very short event that repeats, the end of the event can limit it.
- When does check-in start and stop, counted from the start of the event?
- Is the schedule linked to the location of the group?

**The kiosk finds the person but offers no options.** Check the group:

- Is it active, and does it have a location and a schedule for now?
- Do the age, grade, gender, and campus rules let this person in? Is there room left?
- Does the group have a data view? A strict data view still lets you find the person, but takes away every option.

After a change, read the settings again to see that they are saved. Then close the check-in app completely and start it again before the next test.
