---
title: Use label data properties for Check-In Label Designer Dynamic Text
church: ONE&ALL Church
areas:
- check-in
- lava
added: '2026-06-22'
test_first: false
sources:
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/PrintLabelRequest.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/LabelField.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/DefaultLabelProvider.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/PersonLabelData.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/LabelAttendanceDetail.cs
- https://github.com/SparkDevNetwork/Rock/blob/develop/Rock/CheckIn/v2/Labels/FieldSourceHelper.cs
- https://community.rockrms.com/rocku/check-in/next-gen-labels
---

In the Check-In Label Designer, Custom Text with Dynamic Text enabled is different from Attendee Info, Check-in Info, and Achievement Info data-source text fields. Custom Dynamic Text renders the configured Lava template against merge fields created from the public properties of the label data object selected by the label type. For a Person label, useful top-level fields include Person, PersonAttendance, AllAttendance, Family, IsFirstTime, AreaNames, GroupNames, GroupRoleNames, LocationNames, ScheduleNames, SecurityCode, CheckInDateTime, CurrentDateTime, and achievement lists. Each PersonAttendance item is a label attendance detail with nested Person, Area, Group, Location, Schedule, Campus, Device, SearchType, Source, SecurityCode, StartDateTime, EndDateTime, and GroupMembers values. To read a checked-in group attribute on a Person label, assign the first PersonAttendance item and apply the Attribute filter to attendance.Group, for example Bus # from attendance.Group Attribute BusNumber. Data-source text fields should instead use the built-in Field dropdown because those values are supplied by FieldSourceHelper.GetDataSources for the current label type.
