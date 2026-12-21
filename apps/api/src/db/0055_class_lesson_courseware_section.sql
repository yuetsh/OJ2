-- 课堂任务记下是从课件的哪一节发的（2026-12-21）：class_lesson 加一列可空的 courseware_section_id，
-- 设计见 docs/specs/2026-12-18-courseware-design.md 第 12 节。不挂外键（课件那几张表不让别的表指向它们，见 0053），已有的行都是 null。
ALTER TABLE "class_lesson" ADD COLUMN "courseware_section_id" integer;