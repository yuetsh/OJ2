-- 课件「学生可看」和节对应的自学课（2026-12-22）：courseware 加一列开关（默认关，已有的课件都是关），
-- 新表 courseware_section_tutorial 记一节对应哪几课自学课。设计见 docs/specs/2026-12-18-courseware-design.md 第 15 节。
-- 不碰已有数据；两个外键都是 CASCADE（照 courseware_section_problem）。
CREATE TABLE "courseware_section_tutorial" (
	"section_id" integer NOT NULL,
	"tutorial_id" integer NOT NULL,
	"order" integer NOT NULL,
	CONSTRAINT "courseware_section_tutorial_pkey" PRIMARY KEY("section_id","tutorial_id")
);
--> statement-breakpoint
ALTER TABLE "courseware" ADD COLUMN "student_visible" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "courseware_section_tutorial" ADD CONSTRAINT "courseware_section_tutorial_section_id_fk_courseware_chapter_id" FOREIGN KEY ("section_id") REFERENCES "public"."courseware_chapter"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courseware_section_tutorial" ADD CONSTRAINT "courseware_section_tutorial_tutorial_id_fk_tutorial_id" FOREIGN KEY ("tutorial_id") REFERENCES "public"."tutorial"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "courseware_section_tutorial_tutorial_id_idx" ON "courseware_section_tutorial" USING btree ("tutorial_id");