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

  // 经验雨反汇编常量：白球 117/(level+117)，金球 floor(4*level_exp/100)+5*level，
  // 抖动范围为 [exp-base, exp+base)，base=max(floor(level_exp/100),1)。
  const AWARD_WHITE_PRO = 117;
  const AWARD_GOLD_PRO = 4;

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

  /** 生成一轮经验雨。小游戏会把总经验拆成若干颗球，保证全收集时总和不变。 */
  function buildAwardRain(total, level, seed, count) {
    total = Math.max(0, Math.floor(Number(total) || 0));
    if (!total) return [];
    const rnd = awardRng(seed);
    const levelExp = expForLevel(Math.max(0, Math.floor(Number(level) || 0)));
    const base = Math.max(Math.floor(levelExp / 100), 1);
    const n = Math.max(1, Math.min(total, Math.floor(count || (20 + rnd() * 10))));
    const balls = [];
    const candidates = [];
    let which = 1;
    for (let i = 0; i < n; i++) {
      let gold = false;
      const roll = Math.floor(rnd() * 100);
      if (which > roll) { which = 1; gold = true; }
      else { which += 1; }
      const raw = gold
        ? Math.floor((4 * levelExp) / 100) + Math.max(0, level) * 5
        : Math.round(base * AWARD_WHITE_PRO / (Math.max(0, level) + AWARD_WHITE_PRO));
      const jitter = Math.max(base, 1);
      const lo = Math.max(1, raw - jitter);
      const hi = Math.max(lo + 1, raw + jitter);
      const candidate = lo + Math.floor(rnd() * (hi - lo));
      candidates.push({ candidate: Math.max(1, candidate), gold, side: rnd() < 0.5 ? 'left' : 'right' });
    }
    const weight = candidates.reduce((s, b) => s + b.candidate, 0);
    let remaining = total;
    candidates.forEach((b, i) => {
      const slots = n - i;
      const value = i === n - 1 ? remaining
        : Math.max(1, Math.min(Math.floor(total * b.candidate / weight), remaining - (slots - 1)));
      remaining -= value;
      balls.push({ id: i + 1, value, gold: b.gold, side: b.side, collected: false });
    });
    return balls;
  }

  function blank() {
    return {
      // 灵魂强化
      level: 0,
      unExperience: 0,   // 灵元 / 未使用经验：同一个池子（见文件头说明）
      useProgressExp: 0,
      attribute: 0,
      resetUnmber: 1,    // 新存档被置为 1（PlayerDataStore.load → str w8,#0x30，w8=1）
      // 首屏属性取自原版属性分配界面；存档本身新档是全 0，这里按观测值铺底
      powerAtt: 8,
      wisdomAtt: 0,
      physiqueAtt: 8,
      familyAtt: 4,
      // 灵魂羁绊
      usedCodes: [],
      giftTalents: 0,
      giftsToday: 0,
      giftDay: '',
      roles: [
        { id: 0, name: '白洛竹', rank: 'SR', level: 0, exp: 0, giftMax: 10 },
        { id: 1, name: '白洛竹', rank: 'SSR', level: 0, exp: 0, giftMax: 10 },
      ],
    };
  }

  const Meta = {
    data: null,

    load() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        this.data = raw ? Object.assign(blank(), JSON.parse(raw)) : blank();
      } catch (e) {
        this.data = blank();
      }
      if (!Array.isArray(this.data.roles) || this.data.roles.length !== 2) this.data.roles = blank().roles;
      return this.data;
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
      const gain = levelExp > 99 ? Math.floor(levelExp / 100) : 0;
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
      const idx = DAY_INDEX[weekday % 7];
      return gift.exp[idx] || gift.exp[0] || 0;
    },

    /** 羁绊对话：bond_talks 按好感等级 + 星期取一句 */
    talkFor(level, weekday) {
      const talks = META_DATA.talks || [];
      if (!talks.length) return '';
      const idx = Math.min(Math.max(level, 1), talks.length) - 1;
      const row = talks[idx];
      const text = row.days[DAY_INDEX[weekday % 7]] || row.days[0] || '';
      // 去掉 <color=#RRGGBB> 富文本标签
      return text.replace(/<[^>]+>/g, '');
    },

    sendGift(giftId) {
      const d = this.data;
      const gift = GIFTS.find((g) => g.id === giftId);
      const role = this.role(0);
      if (!gift || !role) return { ok: false, msg: '礼物不存在' };
      // 灵元就是 unExperience：和灵魂强化共用一个池子（原版 send_gift 减的就是 [save+0x24]）
      if (d.unExperience < gift.price) return { ok: false, msg: '灵元不足' };
      if (d.giftsToday >= role.giftMax) return { ok: false, msg: '今日礼物次数已用完' };
      d.unExperience -= gift.price;
      if (d.unExperience < 0) d.unExperience = 0;
      d.giftsToday += 1;
      const exp = this.giftExp(gift, new Date().getDay(), bondTier(role.level));
      const ups = this.addBondExp(role, exp);
      this.save();
      return { ok: true, exp, ups, msg: `好感 +${exp}${ups ? `，羁绊升 ${ups} 级` : ''}` };
    },

    /** 每天重置：礼物次数归零，重置次数恢复到至少 1（原版 PlayerDataStore.refresh_daily_reset） */
    refreshDaily() {
      const d = this.data;
      const today = new Date().toISOString().slice(0, 10);
      if (d.giftDay !== today) {
        d.giftDay = today;
        d.giftsToday = 0;
        // refresh_daily_reset 里能看到常量 1 与 2 的比较，每日把重置次数拉回 1；
        // 具体分支条件没完全还原，这里按「至少保证 1 次」实现
        if (d.resetUnmber < 1) d.resetUnmber = 1;
        this.save();
      }
    },

    /** 礼包码表（来自 APK 内 gift_codes 资源，明文） */
    CODES: (window.__META_DATA__ && window.__META_DATA__.codes && window.__META_DATA__.codes.length)
      ? window.__META_DATA__.codes
      : [{ code: 'test', experience: 100, talents: 0 }],

    /** 兑换码不区分大小写；每个码只能用一次 */
    redeemCode(input) {
      const raw = String(input || '').trim().toLowerCase();
      if (!raw) return { ok: false, msg: '请输入兑换码' };
      const hit = this.CODES.find((c) => c.code.trim().toLowerCase() === raw);
      if (!hit) return { ok: false, msg: '兑换码不存在' };
      if (this.data.usedCodes.includes(hit.code)) return { ok: false, msg: '该兑换码已使用过' };
      this.data.usedCodes.push(hit.code);
      this.data.unExperience += hit.experience || 0;
      this.data.giftTalents += hit.talents || 0;
      this.save();
      return { ok: true, msg: `兑换成功：经验 +${hit.experience}${hit.talents ? `，天赋 +${hit.talents}` : ''}` };
    },

    /** 一世结束后发经验（[推断] 原版由「经验雨」小游戏发放） */
    awardLifeExp(eventsPlayed) {
      const gain = Math.max(10, Math.floor(eventsPlayed * 1.5));
      // 原版不是在结算页直接入账，而是把经验拆成奖励球，在灵魂强化页收集。
      this.beginAwardRain(gain);
      return gain;
    },

    /** 开始一轮待收集的经验雨；有 StorePort 时会随 Meta.save 落盘。 */
    beginAwardRain(total, opts) {
      const options = opts || {};
      const seed = options.seed === undefined ? Date.now() : options.seed;
      const totalExp = Math.max(0, Math.floor(Number(total) || 0));
      this.awardRain = {
        id: 'rain-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        total: totalExp,
        collected: 0,
        active: false,
        status: 'pending',
        level: this.data.level,
        balls: buildAwardRain(totalExp, this.data.level, seed, options.count),
        seed,
      };
      this.save();
      return this.awardRain;
    },

    startAwardRain() {
      if (!this.awardRain || !this.awardRain.balls.length) return false;
      this.awardRain.active = true;
      this.awardRain.status = 'active';
      this.save();
      return true;
    },

    collectAward(id) {
      const rain = this.awardRain;
      if (!rain || !rain.active) return { ok: false, value: 0 };
      const ball = rain.balls.find((b) => b.id === Number(id));
      if (!ball || ball.collected) return { ok: false, value: 0 };
      ball.collected = true;
      rain.collected += ball.value;
      this.data.unExperience += ball.value;
      if (rain.balls.every((b) => b.collected)) {
        rain.active = false;
        rain.status = 'completed';
      }
      this.save();
      return { ok: true, value: ball.value, done: !rain.active };
    },

    awardRainState() {
      const r = this.awardRain;
      if (!r) return null;
      return { total: r.total, collected: r.collected, active: r.active,
        remaining: r.balls.filter((b) => !b.collected).length,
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
      };
      return true;
    },

    expForLevel,
    bondLevelCost,
    bondTier,
    BOND_TALENTS,
    ATTR_FIELDS,
    ATTR_LABEL,
    GIFTS,
    buildAwardRain,
  };

  window.MetaCore = Meta;
})();
