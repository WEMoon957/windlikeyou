-- 0008_skills.down.sql：移除技能系统
DROP TABLE IF EXISTS player_resources;
DROP TABLE IF EXISTS player_skills;
DROP TABLE IF EXISTS story_skill_levels;
DROP TABLE IF EXISTS story_skills;

-- 技能相关的条件与效果随技能表一并清理，再恢复原有约束
-- has_skill 条件若挂在节点或出口上，回滚前必须一并删除，否则 kind 约束无法恢复
DELETE FROM story_conditions WHERE owner_type = 'skill';
DELETE FROM story_conditions WHERE kind = 'has_skill';
DELETE FROM story_effects WHERE kind IN ('unlock_skill', 'grant_resource');

ALTER TABLE story_conditions
  DROP CONSTRAINT IF EXISTS story_conditions_owner_type_check;

ALTER TABLE story_conditions
  ADD CONSTRAINT story_conditions_owner_type_check CHECK (owner_type IN ('node', 'choice', 'chapter'));

-- 条件 kind 枚举恢复原取值（has_skill 一并清理）
ALTER TABLE story_conditions
  DROP CONSTRAINT IF EXISTS story_conditions_kind_check;

ALTER TABLE story_conditions
  ADD CONSTRAINT story_conditions_kind_check
  CHECK (kind IN ('variable', 'has_clue', 'relationship', 'chapter_completed'));

ALTER TABLE story_effects
  DROP CONSTRAINT IF EXISTS story_effects_kind_check;

ALTER TABLE story_effects
  ADD CONSTRAINT story_effects_kind_check CHECK (
    kind IN ('set_variable', 'add_variable', 'grant_clue', 'change_relationship',
             'unlock_ending', 'complete_chapter')
  );
