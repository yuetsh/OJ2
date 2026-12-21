-- 课件的节里挂题（2026-12-21）：新表 courseware_section_problem，讲完这一节练哪几道、一键发成课堂任务，
-- 设计见 docs/specs/2026-12-18-courseware-design.md 第 11 节。只建新表，不碰已有数据；两个外键都是 CASCADE（照 tutorial_problem）。
CREATE TABLE "courseware_section_problem" (
	"section_id" integer NOT NULL,
	"problem_id" integer NOT NULL,
	"order" integer NOT NULL,
	CONSTRAINT "courseware_section_problem_pkey" PRIMARY KEY("section_id","problem_id")
);
--> statement-breakpoint
ALTER TABLE "courseware_section_problem" ADD CONSTRAINT "courseware_section_problem_section_id_fk_courseware_chapter_id" FOREIGN KEY ("section_id") REFERENCES "public"."courseware_chapter"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courseware_section_problem" ADD CONSTRAINT "courseware_section_problem_problem_id_fk_problem_id" FOREIGN KEY ("problem_id") REFERENCES "public"."problem"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "courseware_section_problem_problem_id_idx" ON "courseware_section_problem" USING btree ("problem_id");