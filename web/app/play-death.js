(() => {
  function create(options) {
    const opts = options || {};
    const state = opts.state || {};
    const $ = opts.$ || ((selector) => document.querySelector(selector));
    const escapeHtml = opts.escapeHtml || ((value) => String(value == null ? '' : value));
    const show = opts.show || (() => {});
    const Meta = opts.meta;
    const isPluginRuntime = opts.isPluginRuntime || (() => false);
    const DeathScreenFactory = opts.deathScreenFactory || null;
    let deathView = null;
    let deathShareStatus = '';
    let deathAnim = null;

    function attrTextFromView(view) {
      const attrs = (view && view.attrs) || [];
      const resources = (view && view.resources) || [];
      let text = attrs.map((a) => `${a.label} ${a.value}`).join('　');
      if (resources.length) text += '　' + resources.map((r) => `${r.label} ${r.value}`).join('　');
      return text;
    }

    function removeDeathAnim() {
      const anim = deathAnim;
      if (!anim) return;
      if (anim.timer) clearTimeout(anim.timer);
      if (anim.el && anim.el.parentNode) anim.el.parentNode.removeChild(anim.el);
      anim.screen.classList.remove('is-transitioning');
      anim.screen.inert = false;
      deathAnim = null;
    }

    function deathRewardText(amount, status) {
      const n = Math.max(0, Math.trunc(Number(amount) || 0));
      if (!n) return '';
      return status === 'credited'
        ? `获得灵元 +${n}（已入账）`
        : `本局灵元 +${n}（结算保存后入账）`;
    }

    function setDeathRewardStatus(amount, status) {
      const text = deathRewardText(amount, status);
      if (deathView) {
        deathView.update({ rewardText: text });
        return;
      }
      const el = $('#death-reward');
      if (el) el.textContent = text;
    }

    /**
     * PlayingController.finish_life -> DeathAnimator.play(age, win, callback)。
     * 反汇编：win = 当前事件 type == 2；lose 2.8s / win 4.2s（0x377510 两档），
     * 点击可跳过，动画结束回调 show_end。
     */
    function playDeathAnimation(win, year) {
      const duration = win ? 2000 : 1600;
      const screen = $('#screen-death');
      const overlay = document.createElement('div');
      overlay.id = 'death-anim';
      overlay.className = 'death-anim ' + (win ? 'death-win' : 'death-lose');
      overlay.style.setProperty('--death-duration', duration + 'ms');
      overlay.setAttribute('role', 'button');
      overlay.setAttribute('tabindex', '0');
      overlay.setAttribute('aria-label', '点击继续');
      overlay.innerHTML = `
        <div class="death-scene" aria-hidden="true">
          <div class="death-aura"></div>
          <div class="death-human"></div>
          <div class="death-stele"></div>
          <div class="death-age">${win ? '' : `享年<br><b>${escapeHtml(String(year))}</b>岁`}</div>
        </div>
        <div class="death-hint">点击继续</div>`;
      const dismiss = () => {
        removeDeathAnim();
        if (screen.classList.contains('active')) screen.querySelector('h2')?.focus({ preventScroll: true });
      };
      overlay.addEventListener('click', dismiss);
      overlay.addEventListener('keydown', (ev) => {
        if (['Enter', ' ', 'Escape'].includes(ev.key)) { ev.preventDefault(); dismiss(); }
      });
      screen.classList.add('is-transitioning');
      screen.inert = true;
      document.body.appendChild(overlay);
      deathAnim = { el: overlay, screen, timer: setTimeout(dismiss, duration) };
      overlay.focus({ preventScroll: true });
    }

    function renderDeathScreen(view, terminal, opts) {
      const options = opts || {};
      const talentNames = terminal && Array.isArray(terminal.talents) ? terminal.talents : [];
      const talents = talentNames.length ? talentNames.join('、') : '无';
      const attrText = attrTextFromView(view);
      const log = Array.isArray(view.log) ? view.log : [];
      const lastContent = log.length ? String(log[log.length - 1].content || '') : '';
      const reason = view.reason || (terminal && terminal.reason) || '终';
      const year = Number(view.year) || 0;
      const eventsPlayed = Number(view.eventsPlayed) || 0;
      const seed = terminal && terminal.seed !== undefined ? terminal.seed : '';
      // 正式版结算的灵元回馈（按本局经历事件数）；插件世界保留 expGain=0，不套核心奖励。
      const reward = !isPluginRuntime(state.runtime) && Meta && Meta.data && typeof Meta.lifeReward === 'function'
        ? Meta.lifeReward(eventsPlayed) : 0;
      const rewardText = deathRewardText(reward, 'pending');
      const summaryText = (terminal && terminal.summaryText) || [
        lastContent,
        `享年 ${year} 岁（${reason}）`,
        attrText,
        `天赋：${talents}`,
        `经历事件 ${eventsPlayed} 条 · 种子 ${seed}`,
      ].filter((line) => line !== '').join('\n');
      state.lastSummary = summaryText;
      deathShareStatus = '';
      if (deathView) {
        // 组件模式：结算页整屏更新（app/ui/play-screen.js DeathScreen）。
        deathView.update({
          lastContent,
          year,
          reason,
          attrText,
          talents,
          eventsPlayed,
          seed,
          rewardText,
          shareStatus: '',
        });
      } else {
        $('#death-summary').innerHTML = `
          <p class="death-age-summary">享年 <b>${year}</b> 岁（${escapeHtml(reason)}）</p>
          <p class="death-last-event">${escapeHtml(lastContent)}</p>
          <p>${escapeHtml(attrText)}</p>
          <p>天赋：<b>${escapeHtml(talents)}</b></p>
          <p>经历事件 <b>${eventsPlayed}</b> 条 · 种子 ${escapeHtml(String(seed))}</p>`;
        const rewardEl = $('#death-reward');
        if (rewardEl) rewardEl.textContent = rewardText;
        const shareStatus = $('#death-share-status');
        if (shareStatus) shareStatus.textContent = '';
      }
      // PlayingController.show_end（0xA887EC +0x3C）先播 AudioManager.back 再显示 EndView。
      if (window.GameAudio) window.GameAudio.sfx('back');
      show('death');
      removeDeathAnim();
      if (options.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        playDeathAnimation(!!state.lastDeathWin, year);
      } else {
        $('#screen-death h2')?.focus({ preventScroll: true });
      }
    }

    function setDeathShareStatus(text) {
      deathShareStatus = text || '';
      if (deathView) {
        deathView.update({ shareStatus: deathShareStatus });
        return;
      }
      const status = $('#death-share-status');
      if (status) status.textContent = deathShareStatus;
    }

    async function shareLife() {
      const text = state.lastSummary || '';
      if (!text) return;
      try {
        if (navigator.share) {
          await navigator.share({ title: '异世界转生模拟器', text });
          setDeathShareStatus('已分享');
          return;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          setDeathShareStatus('已复制到剪贴板');
          return;
        }
        setDeathShareStatus('当前环境不支持分享');
      } catch (error) {
        setDeathShareStatus('分享失败');
      }
    }

    function init() {
      const section = $('#screen-death');
      if (!section || !DeathScreenFactory) return false;
      deathView = DeathScreenFactory(section, {
        onShare: shareLife,
        onAgain: opts.onAgain || (() => {}),
      }, {});
      return !!deathView;
    }

    return {
      init,
      removeAnimation: removeDeathAnim,
      render: renderDeathScreen,
      setRewardStatus: setDeathRewardStatus,
      setShareStatus: setDeathShareStatus,
      share: shareLife,
    };
  }

  window.AppPlayDeath = Object.freeze({ create });
})();
