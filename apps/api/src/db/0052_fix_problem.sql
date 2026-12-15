-- 改错题（2026-12-15）：最多改几行，null = 不是改错题。原始代码就是 template 的 TEMPLATE 段，
-- 设计见 docs/specs/2026-12-15-fix-problem-design.md。只加一列可空的列，不碰已有数据。
ALTER TABLE "problem" ADD COLUMN "fix_max_lines" integer;
