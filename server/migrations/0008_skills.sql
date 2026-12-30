-- 0008_skills.sql：技能系统（技能内容、等级曲线、玩家技能与升级资源）
-- 1) 技能内容：技能定义 + 等级曲线（伤害 / 治疗 / 冷却 / 升级消耗）
-- 2) 玩家状态：已获得的技能与等级、升级资源余额
-- 3) 剧情条件与效果扩展：has_skill 条件、unlock_skill 与 grant_resource 效果

-- 条件类型新增 has_skill：剧情可以依赖玩家已获得的技能
-- 归属枚举沿用 0002 的取值（node / choice / chapter），新增 skill
ALTER TABLE story_conditions
  DROP CONSTRAINT IF EXISTS story_conditions_owner_type_check;

ALTER TABLE story_conditions
  ADD CONSTRAINT story_conditions_owner_type_check CHECK (owner_type IN ('node', 'choice', 'chapter', 'skill'));

-- 条件 kind 枚举放开 has_skill（否则技能条件无法落库）
ALTER TABLE story_conditions
  DROP CONSTRAINT IF EXISTS story_conditions_kind_check;

ALTER TABLE story_conditions
  ADD CONSTRAINT story_conditions_kind_check
  CHECK (kind IN ('variable', 'has_clue', 'relationship', 'chapter_completed', 'has_skill'));

-- 效果类型新增 unlock_skill（关键剧情节点解锁技能）与 grant_resource（发放升级资源）
ALTER TABLE story_effects
  DROP CONSTRAINT IF EXISTS story_effects_kind_check;

ALTER TABLE story_effects
  ADD CONSTRAINT story_effects_kind_check CHECK (
    kind IN ('set_variable', 'add_variable', 'grant_clue', 'change_relationship',
             'unlock_ending', 'complete_chapter', 'unlock_skill', 'grant_resource')
  );

-- 技能内容：与角色数值体系联动的系数写在技能上（power_variable + 权重）
CREATE TABLE story_skills (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id            uuid NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  code                text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{0,63}$'),
  title               text NOT NULL,
  description         text NOT NULL DEFAULT '',
  character_id        uuid REFERENCES story_characters(id) ON DELETE SET NULL,
  kind                text NOT NULL CHECK (kind IN ('offense', 'defense', 'heal', 'support')),
  resource_code       text NOT NULL,
  unlock_hint         text NOT NULL DEFAULT '',
  power_variable      text NOT NULL DEFAULT '',
  damage_power_weight double precision NOT NULL DEFAULT 0,
  heal_power_weight   double precision NOT NULL DEFAULT 0,
  status              text NOT NULL CHECK (status IN ('draft', 'pending_author', 'approved', 'published', 'retired')),
  sort_order          int NOT NULL DEFAULT 0,
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX story_skills_story_status_idx ON story_skills (story_id, status, sort_order);

-- 等级曲线：每个等级一行，cost 为升到该等级所需的资源
CREATE TABLE story_skill_levels (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id   uuid NOT NULL REFERENCES story_skills(id) ON DELETE CASCADE,
  level      int NOT NULL CHECK (level >= 1),
  damage     int NOT NULL DEFAULT 0 CHECK (damage >= 0),
  heal       int NOT NULL DEFAULT 0 CHECK (heal >= 0),
  cooldown   int NOT NULL DEFAULT 0 CHECK (cooldown >= 0),
  cost       int NOT NULL DEFAULT 0 CHECK (cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (skill_id, level)
);

-- 玩家已获得的技能：解锁时插入，升级时提升 level
CREATE TABLE player_skills (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id    uuid NOT NULL REFERENCES story_skills(id) ON DELETE CASCADE,
  level       int NOT NULL DEFAULT 1 CHECK (level >= 1),
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  upgraded_at timestamptz,
  UNIQUE (user_id, skill_id)
);
CREATE INDEX player_skills_user_idx ON player_skills (user_id);

-- 升级资源余额：升级技能时扣减，剧情事件可发放
CREATE TABLE player_resources (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code       text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{0,63}$'),
  amount     int NOT NULL DEFAULT 0 CHECK (amount >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, code)
);
