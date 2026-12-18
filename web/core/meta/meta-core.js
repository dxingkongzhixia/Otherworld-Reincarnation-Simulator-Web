/**
 * P5 extracted meta core: the single meta implementation.
 *
 * Loaded by web/index.html through core/meta/meta-entry.js (which maps
 * window.MetaCore → window.Meta) and by tools/test_runtime.mjs. The old
 * web/meta.js compatibility copy was removed in ADR-0062.
 */
/**
 * 元进度系统：灵魂强化（PlayerSaveData）+ 灵魂羁绊（friendship_*）
 *
 * 公式全部来自 libil2cpp.so 反汇编：
 *   SoulStrengthenController.exp_for_level  → (5L+3)*L + 100
 *   SoulStrengthenController.upgrade_once   → 把 min(level_exp/100, unExperience) 转成进度，够一级就升级并 +1 属性点
 *   PlayerSaveData.add_power/wisdom/...     → attribute -1, 对应属性 +1
 *   PlayerSaveData.reset_points             → resetUnmber-1，四项归零并返还总点数
 *   friendship_store.level_cost             → SR: 13x³+9x²+100 / SSR: 18x³+10x²+800，x = level+1
 *   friendship_store.add_exp / total_exp / bond_tier / ssr_unlocked
 *
 * ⚠ 单货币：灵元（买礼物）和「未使用经验」（灵魂强化）在原版是**同一个字段**
 *   PlayerSaveData.unExperience（结构体偏移 0x24）。
 *   证据：SoulBondController.send_gift 读 [save+0x24] 与 friendship_gift.price 比较后原地减回去；
 *        SoulBondController.debug_add_currency 直接把 +10000 加到 [save+0x24]。
 *   所以送礼和升级抢同一个池子，这个池子也就是礼包码和每世结算往里加的东西。
 */
(() => {
  const STORE_KEY = 'isekai.meta.v1';

  /** exp_for_level：升到下一级所需经验 */
  function expForLevel(level) {
    return (5 * level + 3) * level + 100;
  }

  /** 羁绊升级消耗 */
  function bondLevelCost(level, roleId) {
    const x = Math.max(0, level) + 1;
    const v = roleId === 0
      ? 13 * x * x * x + 9 * x * x + 100
      : 18 * x * x * x + 10 * x * x + 800;
    return Math.round(v);
  }

  /** 好感等级：0-4 → 0，5-14 → 1，15-19 → 2，20 → 3 */
  function bondTier(level) {
    if (level > 19) return 3;
    if (level > 14) return 2;
    if (level > 4) return 1;
    return 0;
  }

  const BOND_MAX_LEVEL = 20;
  const ATTR_FIELDS = ['powerAtt', 'wisdomAtt', 'physiqueAtt', 'familyAtt'];
  const ATTR_LABEL = { powerAtt: '力量', wisdomAtt: '智慧', physiqueAtt: '体质', familyAtt: '家境' };

  /**
   * 羁绊档位解锁的五个天赋 id（friendship_store.TALENT_*，TypeDefIndex 3701）。
   * 解锁阈值来自 friendship_store.apply_talents 反汇编：
   *   SR  >= 5  → 89     SR  >= 15 → 90     SR  >= 20 → 91
   *   SSR >= 5  → 92     SSR >= 15 → 93
   * add_talent 是「List.Contains 没有再 Add」，所以只进 id、不进天赋表。
   * 这五个 id 在 assets/textassets/talents_*.txt 里**没有记录**，
   * 它们只是 can_use 的前置条件（修仙世界有 20 条事件要求 89/90/91，各 9 条，92/93 各 1 条）。
   */
  const BOND_TALENTS = [
    { id: 89, role: 0, need: 5, name: '羁绊天赋 · SR Ⅰ' },
    { id: 90, role: 0, need: 15, name: '羁绊天赋 · SR Ⅱ' },
    { id: 91, role: 0, need: 20, name: '羁绊天赋 · SR Ⅲ' },
    { id: 92, role: 1, need: 5, name: '羁绊天赋 · SSR Ⅰ' },
    { id: 93, role: 1, need: 15, name: '羁绊天赋 · SSR Ⅱ' },
  ];

  /** 真实数据来自 APK 的 bond_items / bond_talks / gift_codes（TextAsset） */
  const META_DATA = window.__META_DATA__ || { gifts: [], talks: [], codes: [] };
  const GIFTS = META_DATA.gifts.length ? META_DATA.gifts : [
    { id: 1, name: '野花', price: 100, exp: [8, 8, 10, 10, 12, 14, 16] },
  ];
  /** 星期列顺序：CSV 是 Monday..Sunday，JS getDay() 是 Sunday=0 */
  const DAY_INDEX = [6, 0, 1, 2, 3, 4, 5];

  // 经验雨反汇编常量（SoulStrengthenController.spawn_award 0xA973E8）：
  //   level_exp = exp_for_level(level)
  //   白球 = round_half_even(level_exp * 117 / (level + 117))（0x51EB851F 除法是 /50）
  //   金球 = floor(8 * level_exp / 100) + 5 * level（smull 左移 2 后 >>36）
  //   抖动范围 [exp - w25, exp + w25)，w25 = max(floor(level_exp / 50), 1)，
  //   Random.Range 的 int 上界排他，最后再 max(..., 1)。
  const AWARD_WHITE_PRO = 117;
  const AWARD_GOLD_PRO = 4;
  const AWARD_HOLD_MAGIC = 0x51EB851Fn;

  function awardRng(seed) {
    let s = (Number(seed) >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundHalfEven(x) {
    // System.Math.Round(double)：.5 时向偶数取整（Unity 里由 modf + 奇偶判断实现）。
    if (!Number.isFinite(x)) return 0;
    const f = Math.floor(x);
    const diff = x - f;
    if (diff === 0.5) return (f % 2 === 0) ? f : f + 1;
    return Math.round(x);
  }

  function f32(x) {
    return typeof Math.fround === 'function' ? Math.fround(x) : x;
  }

  /**
   * 生成一轮经验雨：按 SoulStrengthenController.debug_trigger_rain /
   * refresh_award / spawn_award 还原。
   *
   * - 球数默认 20 + Random.Range(0, 10)（原版 debug_trigger_rain: Random.Range(20, 30)）；
   *   `count` 可选，仅测试/兼容调用使用。
   * - 每颗球按原版 RNG 顺序消耗：award_timer(1..3s) → side(0/1) → roll(0..99) →
   *   jitter( [exp-w25, exp+w25) )。
   * - 原版没有「按总经验分摊」；全收集后的总和 = 各球随机值之和（totalExp 由此计算）。
   * - `total` 参数只为旧调用兼容保留，不再参与球值计算。
   */
  function buildAwardRain(total, level, seed, count) {
    const lvl = Math.max(0, Math.floor(Number(level) || 0));
    const levelExp = expForLevel(lvl);
    const rnd = awardRng(seed);
    let n = count === undefined || count === null
      ? 20 + Math.floor(rnd() * 10)
      : Math.floor(Number(count) || 0);
    n = Math.max(0, Math.min(64, n));
    let which = 1;   // OnEnable / debug_trigger_rain：which_award_number = 1
    const balls = [];
    for (let i = 0; i < n; i++) {
      // refresh_award：award_timer = Random.Range(1, 4)（int 上界排他）
      const delay = 1 + Math.floor(rnd() * 3);
      const side = Math.floor(rnd() * 2) === 0 ? 'left' : 'right';
      const roll = Math.floor(rnd() * 100);
      let gold = false;
      if (which > roll) { which = 1; gold = true; }
      else { which += 1; }
      let raw;
      if (gold) {
        raw = Number((BigInt(4 * levelExp) * AWARD_HOLD_MAGIC) >> 36n) + 5 * lvl;
      } else {
        // float32 复现 fmul/fdiv/fsub 的顺序；再按 Math.Round（banker's）取整。
        const denom = f32(lvl + AWARD_WHITE_PRO);
        const ratio = f32(1 - f32(f32(lvl) / denom));
        raw = roundHalfEven(f32(ratio * f32(levelExp)));
      }
      const w25 = Math.max(Number((BigInt(levelExp) * AWARD_HOLD_MAGIC) >> 36n), 1);
      const rolled = raw - w25 + Math.floor(rnd() * (w25 * 2));
      const value = Math.max(1, rolled);
      balls.push({ id: i + 1, value, gold, side, collected: false, spawned: false, delay });
    }
    return balls;
  }

  const GIFT_DEFAULT_NUMBER = 5;   // friendship_store.ensure_role 常量 (5, 10)
  const GIFT_DEFAULT_MAX = 10;

  function localDateKey(date) {
    const d = date || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function blankRole(id, rank) {
    return {
      id, name: '白洛竹', rank, level: 0, exp: 0,
      giftNumber: GIFT_DEFAULT_NUMBER, giftNumberMax: GIFT_DEFAULT_MAX,
      // v2 兼容别名，等于 giftNumberMax
      giftMax: GIFT_DEFAULT_MAX,
    };
  }

  function blank() {
    return {
      // 灵魂强化
      level: 0,
      unExperience: 0,   // 灵元 / 未使用经验：同一个池子（见文件头说明）
      useProgressExp: 0,
      attribute: 0,
      resetUnmber: 1,    // 新存档被置为 1（PlayerDataStore.load → str w8,#0x30，w8=1）
      // 原版 PlayerDataStore.load 无存档时新建 PlayerSaveData：数值字段全 0，
      // 只设置 resetUnmber=1 与 resetDate=today；四维加成来自灵魂强化的加点。
      powerAtt: 0,
      wisdomAtt: 0,
      physiqueAtt: 0,
      familyAtt: 0,
      // 灵魂羁绊
      usedCodes: [],
      // 事件点赞/点踩：按 "<world>:<eventId>" 保存当前档案的投票（1=赞，-1=踩，无记录=0）；
      // 事件静态 like/dislike 为原版基数，展示 = 基数 + 当前投票，避免改写共享事件数据。
      eventVotes: {},
      // 礼包码 talents 写在原版 PlayerSaveData.upDateTalentsCount（0x4C），
      // 网页沿用已有 v2 列名 giftTalents 承载同一个值。
      giftTalents: 0,
      // v2 旧字段：giftDay 现在等价于 resetDate（每日重置日期，本地时区 YYYY-MM-DD）；
      // giftsToday 保留给旧存档迁移/兼容，新逻辑使用 roles[].giftNumber。
      giftsToday: 0,
      giftDay: '',
      // ?? PlayerSaveData.unUsedTime?0x38??reset_points ???? DateTime.Now.ToString()?
      // upDateTime?0x40?? getTalentsCount?0x48?????????????????????
      unUsedTime: '',
      roles: [blankRole(0, 'SR'), blankRole(1, 'SSR')],
    };
  }

  const Meta = {
    data: null,
    /** 原版 SoulStrengthenController.award_exp_queue / award_exp_flowing（不落盘） */
    awardFlow: null,

    load() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        this.data = raw ? Object.assign(blank(), JSON.parse(raw)) : blank();
      } catch (e) {
        this.data = blank();
      }
      this.awardFlow = null;
      this.normalize();
      return this.data;
    },

    /** 兼容旧存档：补齐 roles[].giftNumber / giftNumberMax（giftMax 为 v2 别名）。 */
    normalize() {
      const d = this.data || blank();
      this.data = d;
      if (!Array.isArray(d.roles) || d.roles.length !== 2) {
        const old = Array.isArray(d.roles) ? d.roles : [];
        d.roles = [blankRole(0, 'SR'), blankRole(1, 'SSR')].map((base) => {
          const prev = old.find((r) => r && Number(r.id) === base.id);
          return prev ? Object.assign(base, prev) : base;
        });
      }
      if (typeof d.unUsedTime !== 'string') d.unUsedTime = d.unUsedTime == null ? '' : String(d.unUsedTime);
      const votes = (d.eventVotes && typeof d.eventVotes === 'object' && !Array.isArray(d.eventVotes))
        ? d.eventVotes : {};
      const cleanVotes = {};
      Object.keys(votes).forEach((key) => {
        const v = Number(votes[key]);
        if ((v === 1 || v === -1) && key) cleanVotes[String(key)] = v;
      });
      d.eventVotes = cleanVotes;
      d.roles.forEach((role, idx) => {
        if (!role || typeof role !== 'object') { d.roles[idx] = blankRole(idx, idx === 0 ? 'SR' : 'SSR'); return; }
        const max = Number(role.giftNumberMax !== undefined ? role.giftNumberMax : role.giftMax);
        role.giftNumberMax = Number.isFinite(max) && max > 0 ? Math.trunc(max) : GIFT_DEFAULT_MAX;
        const remain = Number(role.giftNumber);
        role.giftNumber = Number.isFinite(remain) && remain >= 0
          ? Math.trunc(remain)
          : Math.min(GIFT_DEFAULT_NUMBER, role.giftNumberMax);
        role.giftMax = role.giftNumberMax;
      });
      return d;
    },

    save() {
      // Store 负责落盘：localStorage 一定写，SQLite 后端下再异步推一份进库
      if (window.Store) {
        window.Store.push(this.data, this.awardRain);
        return;
      }
      try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); } catch (e) { /* 忽略隐私模式 */ }
    },

    /* ---------- 灵魂强化 ---------- */
    levelExp() { return expForLevel(this.data.level); },

    /** upgrade_once 的等价实现，返回实际升级次数 */
    upgradeOnce() {
      const d = this.data;
      if (d.unExperience < 1) return 0;
      let levelExp = expForLevel(d.level);
      // upgrade_once（0xA972A4）：level_exp <= 99 时 csinc 取 1，而不是 0。
      const gain = levelExp > 99 ? Math.floor(levelExp / 100) : 1;
      const take = Math.min(gain, d.unExperience);
      d.unExperience -= take;
      d.useProgressExp += take;
      let ups = 0;
      while (d.level < 999 && d.useProgressExp >= levelExp) {
        d.useProgressExp -= levelExp;
        d.level += 1;
        d.attribute += 1;
        levelExp = expForLevel(d.level);
        ups++;
      }
      this.save();
      return ups;
    },

    addPoint(field) {
      const d = this.data;
      if (d.attribute < 1 || !ATTR_FIELDS.includes(field)) return false;
      d.attribute -= 1;
      d[field] += 1;
      this.save();
      return true;
    },

    resetPoints() {
      const d = this.data;
      if (d.resetUnmber < 1) return false;
      d.resetUnmber -= 1;
      d.attribute += ATTR_FIELDS.reduce((s, f) => s + d[f], 0);
      for (const f of ATTR_FIELDS) d[f] = 0;
      // ??? DateTime.Now.ToString()????? culture??????? ISO UTC?
      // ????? Windows/Linux ? CI ??????????????????
      d.unUsedTime = new Date().toISOString();
      this.save();
      return true;
    },

    /* ---------- 灵魂羁绊 ---------- */
    role(id) { return this.data.roles.find((r) => r.id === id); },

    /** need_next(role)：当前等级升下一级所需 */
    needNext(role) {
      if (!role || role.level > BOND_MAX_LEVEL - 1) return 0;
      return bondLevelCost(role.level, role.id);
    },

    /** add_exp：返回升级数 */
    addBondExp(role, amount) {
      if (!role || amount < 1 || role.level > BOND_MAX_LEVEL - 1) return 0;
      role.exp += amount;
      let gained = 0;
      while (role.level < BOND_MAX_LEVEL) {
        const cost = bondLevelCost(role.level, role.id);
        if (cost < 1 || role.exp - cost < 0) break;
        role.exp -= cost;
        role.level += 1;
        gained++;
      }
      this.save();
      return gained;
    },

    ssrUnlocked() {
      const sr = this.role(0);
      return !!sr && sr.level > 4;
    },

    /* ---------- 羁绊天赋 89–93 ---------- */

    /** 每个羁绊天赋的解锁状态（给界面用） */
    bondTalents() {
      return BOND_TALENTS.map((t) => {
        const role = this.role(t.role);
        const level = role ? role.level : 0;
        return Object.assign({}, t, { level, unlocked: level >= t.need });
      });
    },

    /** 本局开局应带上的羁绊天赋 id（apply_talents 的等价物） */
    bondTalentIds() {
      return this.bondTalents().filter((t) => t.unlocked).map((t) => t.id);
    },

    /** 礼物当天经验：直接用 bond_items 里对应星期的值（原版 exp_today 即如此） */
    giftExp(gift, weekday) {
      const idx = DAY_INDEX[((weekday % 7) + 7) % 7];
      return gift.exp[idx] || gift.exp[0] || 0;
    },

    /**
     * bonus_today（VA 0xA790AC）：exp 数组里存在某天 < 今天经验时为 true。
     * 礼物表里加成日比基础值高 20%，所以等价于「今天经验 > 全周最小值」。
     */
    bonusToday(gift, weekday) {
      if (!gift || !Array.isArray(gift.exp) || !gift.exp.length) return false;
      const today = this.giftExp(gift, weekday);
      return gift.exp.some((v) => Number(v) < today);
    },

    bonusGifts(weekday) {
      return GIFTS.filter((g) => this.bonusToday(g, weekday));
    },

    /** bonus_text（VA 0xA93544）：今日 +20% 的礼物名列表；字面量来自资源字符串。 */
    bonusText(weekday) {
      const names = this.bonusGifts(weekday).map((g) => g.name);
      return names.length ? '今日+20%：' + names.join('、') : '';
    },

    /** talk_stage（VA 0xA7A624）：好感等级 → 对话阶段 0..4 */
    talkStage(level) {
      if (level > 19) return 4;
      if (level > 14) return 3;
      if (level > 9) return 2;
      if (level > 4) return 1;
      return 0;
    },

    /**
     * talk_for（VA 0xA7A214）：按 role_id + 好感阶段选对话行（SR 1..5，SSR 6..10），
     * 星期列 = (weekday_index + day_offset) mod 7。返回原文（保留 <color=...> 标签，
     * UI 侧负责渲染色字）。
     */
    talkFor(roleId, level, weekday, dayOffset) {
      const talks = META_DATA.talks || [];
      if (!talks.length) return '';
      const stage = this.talkStage(Number(level) || 0);
      const id = stage + (Number(roleId) === 0 ? 1 : 6);
      const row = talks.find((t) => Number(t.id) === id) || talks[Math.min(id - 1, talks.length - 1)];
      if (!row || !Array.isArray(row.days)) return '';
      const base = DAY_INDEX[(((Number(weekday) || 0) % 7) + 7) % 7];
      const idx = (((base + (Number(dayOffset) || 0)) % 7) + 7) % 7;
      return row.days[idx] || row.days[0] || '';
    },

    /** send_gift（VA 0xA93F04）：对 current_role 赠送礼物，扣灵元与角色剩余次数。 */
    sendGift(giftId, roleId) {
      this.normalize();
      const d = this.data;
      const rid = roleId === undefined ? 0 : Number(roleId);
      const gift = GIFTS.find((g) => g.id === giftId);
      const role = this.role(rid);
      if (!gift || !role) return { ok: false, msg: '礼物不存在' };
      // 原版顺序：先判灵元（0x24 >= price），再查角色/满级/剩余礼物次数
      if (d.unExperience < gift.price) return { ok: false, msg: '灵元不足，无法赠送' };
      if (rid === 1 && !this.ssrUnlocked()) return { ok: false, msg: '白洛竹 SSR 尚未解锁' };
      if (role.level >= BOND_MAX_LEVEL) return { ok: false, msg: '这个角色已经满级了' };
      if (role.giftNumber <= 0) return { ok: false, msg: '礼物次数不足，等待补充礼物次数' };
      const oldTier = bondTier(role.level);
      d.unExperience -= gift.price;
      role.giftNumber -= 1;
      const exp = this.giftExp(gift, new Date().getDay());
      const ups = this.addBondExp(role, exp);
      this.save();
      const newTier = bondTier(role.level);
      return {
        ok: true, exp, ups, roleId: rid, remaining: role.giftNumber, tierUp: newTier > oldTier,
        msg: `好感 +${exp}，剩余礼物 ${role.giftNumber}${ups ? `，等级提升 ${ups}` : ''}`,
      };
    },

    /**
     * refresh_daily_reset（VA 0xA7C90C）+ load 迁移：
     *  - 本地日期（resetDate）与 giftDay 不同：写回今天并把 resetUnmber 置 1，保存；
     *  - 同一天：resetUnmber < 0 → 0；resetUnmber >= 2 → 1（不落盘，等下一次 save）。
     * 注意：friendship_save 本身没有日期字段，原版礼物次数不按天重置（只有 debug_add_gift 补充）。
     */
    refreshDaily() {
      this.normalize();
      const d = this.data;
      const today = localDateKey(new Date());
      if (d.giftDay !== today) {
        d.giftDay = today;
        d.resetUnmber = 1;
        this.save();
      } else if (d.resetUnmber < 0) {
        d.resetUnmber = 0;
      } else if (d.resetUnmber >= 2) {
        d.resetUnmber = 1;
      }
    },

    /** 礼包码表（来自 APK 内 gift_codes 资源，明文） */
    CODES: (window.__META_DATA__ && window.__META_DATA__.codes && window.__META_DATA__.codes.length)
      ? window.__META_DATA__.codes
      : [{ code: 'test', experience: 100, talents: 0 }],

    /** 兑换码不区分大小写；每个码只能用一次。写 max(exp,0) 与 upDateTalentsCount。 */
    redeemCode(input) {
      const raw = String(input || '').trim().toLowerCase();
      if (!raw) return { ok: false, msg: '请输入兑换码' };
      const hit = this.CODES.find((c) => c.code.trim().toLowerCase() === raw);
      if (!hit) return { ok: false, msg: '兑换码不存在' };
      if (this.data.usedCodes.includes(hit.code)) return { ok: false, msg: '该兑换码已使用过' };
      const exp = Math.max(0, Math.trunc(Number(hit.experience) || 0));
      const talents = Math.max(0, Math.trunc(Number(hit.talents) || 0));
      this.data.usedCodes.push(hit.code);
      this.data.unExperience += exp;
      // 原版 GiftCodeController.send（VA 0xA832D8）：talents>=1 加到 upDateTalentsCount（0x4C），
      // 网页沿用已有 profile_state.gift_talents 列承载该计数。
      if (talents >= 1) this.data.giftTalents += talents;
      this.save();
      return {
        ok: true, exp, talents,
        msg: `兑换成功：经验 +${exp}${talents >= 1 ? `，天赋 +${talents}` : ''}`,
      };
    },

    /**
     * 原版 PlayingController.enter_life 在进入新一世时执行：
     *   data.level = 1
     *   data.useProgressExp = 0
     *   if (data.unExperience <= 0) data.unExperience = 100
     *   PlayerDataStore.save(data)
     * 该行为在 PropertyController.enter_life（VA 0xA8BF00）中确认。
     */
    onEnterLife() {
      const d = this.data;
      if (!d) return null;
      d.level = 1;
      d.useProgressExp = 0;
      if ((d.unExperience || 0) <= 0) d.unExperience = 100;
      this.save();
      return d;
    },

    /**
     * 旧网页版按「事件数×1.5」推断的一生结算经验。
     * 反汇编确认原版 PlayingController.finish_life / show_end 不发经验，
     * PlayerSaveData.localAwardNumber 也没有正常写入点（只有调试入口
     * debug_trigger_rain 写 20–29）；因此 play.js 不再在一世结束时调用它，
     * 仅保留给显式调试/兼容调用。
     */
    awardLifeExp(eventsPlayed) {
      const gain = Math.max(10, Math.floor(eventsPlayed * 1.5));
      this.beginAwardRain(gain);
      return gain;
    },

    /**
     * 开始一轮待收集的经验雨；有 StorePort 时会随 Meta.save 落盘。
     * 第一个参数兼容旧的 total 形式，但原版经验雨没有“总经验分摊”，球值由
     * spawn_award 的等级公式逐颗随机产生（ADR-0073）。
     */
    beginAwardRain(totalOrOptions, opts) {
      const options = (totalOrOptions && typeof totalOrOptions === 'object')
        ? totalOrOptions : (opts || {});
      const seed = options.seed === undefined ? Date.now() : options.seed;
      const level = options.level === undefined
        ? Math.max(0, Math.floor(Number(this.data.level) || 0))
        : Math.max(0, Math.floor(Number(options.level) || 0));
      const balls = buildAwardRain(0, level, seed, options.count);
      const totalExp = balls.reduce((sum, b) => sum + Math.max(0, Number(b.value) || 0), 0);
      this.awardRain = {
        id: 'rain-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        total: totalExp,
        collected: 0,
        active: false,
        status: 'pending',
        level,
        balls,
        seed,
        timer: 0,
        whichAwardNumber: 1,
      };
      this.save();
      return this.awardRain;
    },

    /**
     * SoulStrengthenController.debug_trigger_rain（0xA97BC8）：
     * EnableAwardRain=1、AwardRoot 显示、localAwardNumber=Random.Range(20,30)、
     * award_timer=0、which_award_number=1。网页的等价值是创建一个 active 的
     * awardRain 并立即生成第一颗球。
     */
    debugTriggerRain(options) {
      const opts = Object.assign({}, options || {});
      const rain = this.beginAwardRain(0, opts);
      rain.active = true;
      rain.status = 'active';
      rain.timer = 0;
      rain.whichAwardNumber = 1;
      this.spawnAwardBall();
      this.save();
      return rain;
    },

    /** refresh_award / spawn_award 的计时器：把下一颗预计算球标记为已生成。 */
    spawnAwardBall() {
      const rain = this.awardRain;
      if (!rain || !Array.isArray(rain.balls)) return false;
      const next = rain.balls.find((b) => !b.spawned && !b.collected);
      if (!next) return false;
      next.spawned = true;
      rain.timer = Math.max(0, Number(next.delay) || 0);
      return true;
    },

    startAwardRain() {
      if (!this.awardRain || !this.awardRain.balls.length) return false;
      this.awardRain.active = true;
      this.awardRain.status = 'active';
      if (!this.awardRain.balls.some((b) => b.spawned)) this.spawnAwardBall();
      if (!Number.isFinite(Number(this.awardRain.timer))) this.awardRain.timer = 0;
      this.save();
      return true;
    },

    /**
     * 推进 spawn_award 的计时器（单位秒）。页面在强化页用 rAF/interval 调它；
     * 单元测试可直接传入时间。第一颗球由 startAwardRain/debugTriggerRain 立即生成。
     */
    tickAwardRain(dt) {
      const rain = this.awardRain;
      if (!rain || !rain.active) return false;
      let left = Math.max(0, Number(dt) || 0);
      let changed = false;
      if (!rain.balls.some((b) => b.spawned) && !rain.balls.some((b) => b.collected)) {
        this.spawnAwardBall();
        return true;
      }
      let guard = 0;
      while (left > 0 && guard++ < 128) {
        if (rain.timer > 0) {
          const step = Math.min(left, rain.timer);
          rain.timer -= step;
          left -= step;
          if (rain.timer > 1e-9) break;
        }
        const hasUnspawned = rain.balls.some((b) => !b.spawned && !b.collected);
        if (!hasUnspawned) { rain.timer = 0; break; }
        if (!this.spawnAwardBall()) break;
        changed = true;
      }
      return changed;
    },

    /**
     * SoulStrengthenController.collect_award（0xA97980）+ award_exp_flow（0xA98808）：
     *   collect_award 只把球值入队并启动 flow（不立即加 unExperience），随后保存已收集状态；
     *   flow 先 wait 1.0s，再一次性取出队列求和：step=total/5、rem=total%5，
     *   每 0.1s 加一次 step（共 5 次），第 6 次加 rem 后 save/render，flowing=false。
     * 队列/flowing 是运行时状态（与原版一致，不落盘）。
     */
    collectAward(id) {
      const rain = this.awardRain;
      if (!rain || !rain.active) return { ok: false, value: 0 };
      const ball = rain.balls.find((b) => b.id === Number(id));
      if (!ball || ball.collected) return { ok: false, value: 0 };
      ball.collected = true;
      rain.collected += ball.value;
      this.enqueueAwardFlow(ball.value);
      if (rain.balls.every((b) => b.collected)) {
        rain.active = false;
        rain.status = 'completed';
      }
      this.save();
      return { ok: true, value: ball.value, done: !rain.active };
    },

    ensureAwardFlow() {
      if (!this.awardFlow || typeof this.awardFlow !== 'object') {
        this.awardFlow = { flowing: false, stage: 'idle', queue: [], wait: 0, step: 0, rem: 0, count: 0 };
      }
      return this.awardFlow;
    },

    enqueueAwardFlow(exp) {
      const flow = this.ensureAwardFlow();
      flow.queue.push(Math.max(0, Math.trunc(Number(exp) || 0)));
      if (!flow.flowing) {
        flow.flowing = true;
        flow.stage = 'wait';
        flow.wait = 1.0; // WaitForSecondsRealtime(1.0f)
        flow.step = 0;
        flow.rem = 0;
        flow.count = 0;
      }
      return flow;
    },

    awardFlowState() {
      const flow = this.ensureAwardFlow();
      return {
        flowing: !!flow.flowing,
        stage: flow.stage,
        waiting: Number(flow.wait) || 0,
        step: flow.step,
        rem: flow.rem,
        count: flow.count,
        queued: flow.queue.length,
        queuedSum: flow.queue.reduce((s, v) => s + v, 0),
      };
    },

    /** 推进 award_exp_flow 状态机（单位秒）；由页面计时器调用，测试可直接传时间。 */
    tickAwardFlow(dt) {
      const flow = this.ensureAwardFlow();
      if (!flow.flowing) return { changed: false, credited: 0, saved: false, flowing: false, done: true };
      let left = Math.max(0, Number(dt) || 0);
      let credited = 0;
      let saved = false;
      let guard = 0;
      const INTERVAL = 0.1; // 0x376f78 = 0.1f
      while (guard++ < 512) {
        if (flow.stage === 'wait') {
          if (left < flow.wait) { flow.wait -= left; left = 0; break; }
          left -= flow.wait;
          flow.wait = 0;
          // 一次性清空队列求和（Dequeue 循环）：step = total/5，rem = total%5
          let total = 0;
          while (flow.queue.length) total += flow.queue.shift();
          flow.step = Math.trunc(total / 5);
          flow.rem = total - flow.step * 5;
          flow.count = 0;
          flow.stage = 'credit';
          // 等待结束的同一帧先入账第一段 step + render
          this.data.unExperience += flow.step;
          credited += flow.step;
          flow.count = 1;
          flow.wait = INTERVAL;
          if (left <= 0) break;
          continue;
        }
        if (flow.stage === 'credit') {
          if (left < flow.wait) { flow.wait -= left; left = 0; break; }
          left -= flow.wait;
          flow.wait = 0;
          if (flow.count < 5) {
            this.data.unExperience += flow.step;
            credited += flow.step;
            flow.count += 1;
            flow.wait = INTERVAL;
            if (left <= 0) break;
            continue;
          }
          // 第 6 次：加 rem → save → render → flowing=false
          this.data.unExperience += flow.rem;
          credited += flow.rem;
          this.save();
          saved = true;
          flow.flowing = false;
          flow.stage = 'idle';
          flow.step = 0;
          flow.rem = 0;
          flow.count = 0;
          flow.wait = 0;
          // 原版此时直接返回；网页在 credit 期间仍可能有新球入队，自动重启下一轮避免经验卡在队列里。
          if (flow.queue.length) {
            flow.flowing = true;
            flow.stage = 'wait';
            flow.wait = 1.0;
            if (left <= 0) break;
            continue;
          }
          break;
        }
        break;
      }
      return { changed: credited !== 0 || saved, credited, saved, flowing: !!flow.flowing, done: !flow.flowing };
    },

    awardRainState() {
      const r = this.awardRain;
      if (!r) return null;
      return { total: r.total, collected: r.collected, active: r.active,
        remaining: r.balls.filter((b) => !b.collected).length,
        spawnedRemaining: r.balls.filter((b) => b.spawned && !b.collected).length,
        balls: r.balls.map((b) => Object.assign({}, b)) };
    },

    /** 从 StorePort 快照恢复经验雨（v4 主存储 / 远程存档）。 */
    adoptAwardRain(record) {
      if (!record || !Array.isArray(record.balls) || !record.balls.length) return false;
      const balls = record.balls.map((b, i) => ({
        id: Number(b.id === undefined || b.id === null ? i + 1 : b.id),
        value: Number(b.value || 0),
        gold: b.kind ? String(b.kind) === 'gold' : !!b.gold,
        side: b.side === 'right' ? 'right' : 'left',
        collected: !!b.collectedAt || !!b.collected,
        // v4 快照不存 spawned/timer；恢复后把未收集球视为已生成，避免刷新后永远卡在等待。
        spawned: b.spawned === undefined ? !(!!b.collectedAt || !!b.collected) : !!b.spawned,
        delay: Number(b.delay || 0),
      }));
      const total = Number(record.totalExp !== undefined && record.totalExp !== null ? record.totalExp : (record.total || 0));
      const collected = Number(record.collectedExp !== undefined && record.collectedExp !== null
        ? record.collectedExp
        : (record.collected !== undefined ? record.collected : balls.reduce((s, b) => s + (b.collected ? b.value : 0), 0)));
      const status = record.status || (balls.every((b) => b.collected) ? 'completed' : 'pending');
      this.awardRain = {
        id: record.id || null,
        total,
        collected,
        active: status === 'active',
        status,
        level: Number(record.level === undefined ? this.data.level : record.level),
        balls,
        seed: record.seed === undefined ? null : record.seed,
        timer: 0,
        whichAwardNumber: 1,
      };
      return true;
    },

    /* ---------- 事件点赞/点踩（按事件绑定到当前档案） ---------- */
    eventVoteKey(worldKey, eventId) {
      return String(worldKey || '') + ':' + String(eventId == null ? '' : eventId);
    },

    getEventVote(worldKey, eventId) {
      const votes = (this.data && this.data.eventVotes && typeof this.data.eventVotes === 'object')
        ? this.data.eventVotes : {};
      const v = Number(votes[this.eventVoteKey(worldKey, eventId)]);
      return v === 1 || v === -1 ? v : 0;
    },

    /** 点赞/点踩切换：同向再点取消；赞↔踩互斥；返回新投票值。 */
    toggleEventVote(worldKey, eventId, kind) {
      const data = this.data || (this.data = blank());
      if (!data.eventVotes || typeof data.eventVotes !== 'object' || Array.isArray(data.eventVotes)) {
        data.eventVotes = {};
      }
      const key = this.eventVoteKey(worldKey, eventId);
      const wanted = (kind === 'dislike' || kind === 'down' || kind === -1) ? -1 : 1;
      const prev = Number(data.eventVotes[key]);
      const current = prev === 1 || prev === -1 ? prev : 0;
      const next = current === wanted ? 0 : wanted;
      if (next === 0) delete data.eventVotes[key];
      else data.eventVotes[key] = next;
      this.save();
      return next;
    },

    eventVoteCounts(worldKey, eventId, baseLike, baseDislike) {
      const likeBase = Math.max(0, Math.trunc(Number(baseLike) || 0));
      const dislikeBase = Math.max(0, Math.trunc(Number(baseDislike) || 0));
      const vote = this.getEventVote(worldKey, eventId);
      return {
        like: likeBase + (vote === 1 ? 1 : 0),
        dislike: dislikeBase + (vote === -1 ? 1 : 0),
        vote,
      };
    },

    expForLevel,
    bondLevelCost,
    bondTier,
    localDateKey,
    GIFT_DEFAULT_NUMBER,
    GIFT_DEFAULT_MAX,
    BOND_TALENTS,
    ATTR_FIELDS,
    ATTR_LABEL,
    GIFTS,
    buildAwardRain,
  };

  window.MetaCore = Meta;
})();
