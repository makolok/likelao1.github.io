(function () {
    const DISMISS_UNTIL_KEY = 'lao_quiz_pwa_guide_dismissed_until';
    const INSTALLED_FLAG_KEY = 'lao_quiz_pwa_installed';
    const DISMISS_MS = 24 * 60 * 60 * 1000;

    function detectStandaloneMode() {
        const displayModeStandalone =
            window.matchMedia &&
            (window.matchMedia('(display-mode: standalone)').matches ||
                window.matchMedia('(display-mode: fullscreen)').matches ||
                window.matchMedia('(display-mode: minimal-ui)').matches);
        const iosStandalone = window.navigator.standalone === true;
        const androidReferrerApp =
            typeof document.referrer === 'string' &&
            document.referrer.startsWith('android-app://');
        return Boolean(displayModeStandalone || iosStandalone || androidReferrerApp);
    }

    function createPWAInstallManager() {
        const ua = navigator.userAgent || '';
        const isIOS =
            /iPad|iPhone|iPod/.test(ua) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isAndroid = /Android/i.test(ua);
        const isMobile = isIOS || isAndroid || /Mobi/i.test(ua);

        let inAppBrowser = null;
        if (/Line\//i.test(ua)) inAppBrowser = 'LINE';
        else if (/FBAN|FBAV|FB_IAB/i.test(ua)) inAppBrowser = 'Facebook';
        else if (/Messenger|FBMS/i.test(ua)) inAppBrowser = 'Messenger';
        else if (/TikTok|BytedanceWebview|Musical_ly/i.test(ua)) inAppBrowser = 'TikTok';
        else if (/WhatsApp/i.test(ua)) inAppBrowser = 'WhatsApp';

        let isStandalone = detectStandaloneMode();
        let isInstalled = isStandalone || localStorage.getItem(INSTALLED_FLAG_KEY) === 'true';
        let deferredPrompt = null;
        let canOneTapInstall = false;
        const subscribers = new Set();

        const getState = () => {
            isStandalone = detectStandaloneMode();
            if (isStandalone) {
                isInstalled = true;
                try {
                    localStorage.setItem(INSTALLED_FLAG_KEY, 'true');
                } catch (_) {}
            }
            return {
                isIOS,
                isAndroid,
                isMobile,
                inAppBrowser,
                isStandalone,
                isInstalled,
                canOneTapInstall
            };
        };

        const emit = () => {
            const state = getState();
            subscribers.forEach((cb) => cb(state));
        };

        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredPrompt = e;
            canOneTapInstall = true;
            emit();
        });

        window.addEventListener('appinstalled', () => {
            deferredPrompt = null;
            canOneTapInstall = false;
            isInstalled = true;
            try {
                localStorage.setItem(INSTALLED_FLAG_KEY, 'true');
            } catch (_) {}
            const sheet = document.getElementById('pwa-install-sheet');
            if (sheet) sheet.style.display = 'none';
            emit();
        });

        const standaloneMq =
            window.matchMedia && window.matchMedia('(display-mode: standalone)');
        if (standaloneMq && standaloneMq.addEventListener) {
            standaloneMq.addEventListener('change', emit);
        }

        function buildExternalBrowserUrl() {
            const url = new URL(window.location.href);
            url.searchParams.set('openExternalBrowser', '1');
            return url.toString();
        }

        async function promptOneTapInstall() {
            if (!deferredPrompt) return false;
            deferredPrompt.prompt();
            const result = await deferredPrompt.userChoice;
            deferredPrompt = null;
            canOneTapInstall = false;
            const accepted = Boolean(result && result.outcome === 'accepted');
            if (accepted) {
                isInstalled = true;
                try {
                    localStorage.setItem(INSTALLED_FLAG_KEY, 'true');
                } catch (_) {}
            }
            emit();
            return accepted;
        }

        return {
            getState,
            buildExternalBrowserUrl,
            promptOneTapInstall,
            subscribe: (cb) => {
                subscribers.add(cb);
                return () => subscribers.delete(cb);
            }
        };
    }

    const pwaManager = createPWAInstallManager();
    window.usePWAInstall = () => pwaManager.getState();
    window.pwaInstallManager = pwaManager;

    const IOS_STEPS = [
        '1/3: ກົດປຸ່ມ [↑] ຢູ່ມຸມຂວາເທິງ (ຂ້າງຊື່ເວັບ) ຫຼື ແຖບລຸ່ມ ແລ້ວເລືອກ •••',
        '2/3: ເລືອກແຖວ [+] Add to Home Screen (ເພີ່ມໃສ່ໜ້າຈໍຫຼັກ)',
        '3/3: ກົດປຸ່ມ Add ຢູ່ມຸມຂວາເທິງ ເພື່ອຕິດຕັ້ງແອັບລົງໜ້າຈໍ'
    ];

    const ANDROID_STEPS = [
        '1/4: ກົດປຸ່ມ ⋮ ຢູ່ມຸມຂວາເທິງ ຫຼື ☰ ຢູ່ມຸມຂວາລຸ່ມ',
        '2/4: ເລືອກ "ຕິດຕັ້ງແອັບ" (Install app)',
        '3/4: ຖ້າບໍ່ມີຄຳວ່າຕິດຕັ້ງ ໃຫ້ເລືອກ "ເພີ່ມລົງໃນໜ້າຈໍຫຼັກ" / "ສ້າງທາງລັດ" / "ໜ້າຈໍຫຼັກ" / "ເພີ່ມອັດຕະໂນມັດ"',
        '4/4: ກົດຢືນຢັນເພື່ອເພີ່ມໄອຄອນແອັບຂຶ້ນໜ້າໂຮມ'
    ];

    let activePlatform = pwaManager.getState().isAndroid ? 'android' : 'ios';
    let activeStep = 0;

    function speakStep(text) {
        if (!('speechSynthesis' in window)) return;
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'lo-LA';
        window.speechSynthesis.speak(utterance);
    }

    function renderPhoneSvg(platform, step) {
        if (platform === 'ios') {
            return `
            <svg viewBox="0 0 250 112" width="100%" height="106" style="display:block;border-radius:8px;background:#0b1220;border:1px solid #334155;">
                <rect x="62" y="4" width="126" height="104" rx="13" fill="#1e293b" stroke="#38bdf8" stroke-width="1.5"/>
                <rect x="70" y="11" width="110" height="16" rx="4" fill="#0f172a"/>
                <text x="76" y="22" fill="#e2e8f0" font-size="6.8">quiz.app</text>
                <text x="148" y="22" fill="#38bdf8" font-size="8.5" font-weight="bold">[↑]</text>
                <text x="165" y="22" fill="#fbbf24" font-size="8.5" font-weight="bold">•••</text>
                <rect x="74" y="32" width="102" height="46" rx="6" fill="#334155"/>
                <text x="125" y="50" text-anchor="middle" fill="#38bdf8" font-size="7.5" font-weight="bold">iOS Safari (${step + 1}/3)</text>
                <text x="125" y="64" text-anchor="middle" fill="#ffffff" font-size="7">[+] Add to Home Screen</text>
                <rect x="70" y="83" width="110" height="18" rx="4" fill="#0f172a"/>
                <text x="125" y="95" text-anchor="middle" fill="#38bdf8" font-size="8.5" font-weight="bold">←   →   [↑]   ⊞</text>
                ${step === 0 ? `<line x1="153" y1="27" x2="153" y2="39" stroke="#facc15" stroke-width="2"/><line x1="125" y1="81" x2="125" y2="72" stroke="#facc15" stroke-width="2"/>` : ''}
                ${step === 1 ? `<rect x="78" y="54" width="94" height="15" rx="3" fill="none" stroke="#22c55e" stroke-width="1.8"/>` : ''}
                ${step === 2 ? `<circle cx="168" cy="39" r="7" fill="none" stroke="#f97316" stroke-width="1.8"/>` : ''}
            </svg>`;
        }

        return `
        <svg viewBox="0 0 250 112" width="100%" height="106" style="display:block;border-radius:8px;background:#0b1220;border:1px solid #334155;">
            <rect x="62" y="4" width="126" height="104" rx="13" fill="#1e293b" stroke="#22c55e" stroke-width="1.5"/>
            <rect x="70" y="11" width="110" height="16" rx="4" fill="#0f172a"/>
            <text x="76" y="22" fill="#e2e8f0" font-size="6.8">Android Browser</text>
            <text x="171" y="22" fill="#facc15" font-size="10.5" font-weight="bold">⋮</text>
            <rect x="74" y="32" width="102" height="46" rx="6" fill="#334155"/>
            <text x="125" y="47" text-anchor="middle" fill="#4ade80" font-size="7.5" font-weight="bold">Android (${step + 1}/4)</text>
            <text x="125" y="59" text-anchor="middle" fill="#ffffff" font-size="6.4">ຕິດຕັ້ງແອັບ / ເພີ່ມລົງໃນໜ້າຈໍຫຼັກ</text>
            <text x="125" y="70" text-anchor="middle" fill="#cbd5e1" font-size="6">ສ້າງທາງລັດ / ໜ້າຈໍຫຼັກ / ເພີ່ມອັດຕະໂນມັດ</text>
            <rect x="70" y="83" width="110" height="18" rx="4" fill="#0f172a"/>
            <text x="171" y="95" fill="#facc15" font-size="9.5" font-weight="bold">☰</text>
            ${step === 0 ? `<circle cx="173" cy="19" r="6.5" fill="none" stroke="#facc15" stroke-width="1.8"/><circle cx="173" cy="92" r="6.5" fill="none" stroke="#facc15" stroke-width="1.8"/>` : ''}
        </svg>`;
    }

    function ensureHeaderButtons() {
        const headers = document.querySelectorAll(
            '#home-screen > div > div:first-child, #main-quiz-wrapper > div:first-child > div:first-child'
        );
        headers.forEach((bar) => {
            if (bar.querySelector('.pwa-header-install-btn')) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pwa-header-install-btn';
            btn.title = 'ວິທີຕິດຕັ້ງແອັບລົງໜ້າຈໍ';
            btn.innerHTML = '📲 ຕິດຕັ້ງ';
            btn.style.cssText =
                'background:#0284c7;color:#ffffff;border:none;border-radius:5px;padding:3px 7px;font-size:0.72rem;font-weight:bold;cursor:pointer;margin-left:auto;margin-right:6px;white-space:nowrap;';
            btn.onclick = () => openPWAModal(true);

            const lockBtn = bar.querySelector('img[onclick*="teacherUnlock"]');
            if (lockBtn) bar.insertBefore(btn, lockBtn);
            else bar.appendChild(btn);
        });
    }

    function ensureModalMounted() {
        ensureHeaderButtons();
        if (document.getElementById('pwa-install-sheet')) return;

        const sheet = document.createElement('div');
        sheet.id = 'pwa-install-sheet';
        sheet.style.cssText =
            'display:none;position:fixed;inset:0;background:rgba(2,6,23,0.9);z-index:10060;justify-content:center;align-items:center;padding:10px;overflow:hidden;box-sizing:border-box;';

        sheet.innerHTML = `
            <div style="width:100%;max-width:390px;max-height:96dvh;overflow:hidden;background:#1e293b;border:2px solid #38bdf8;border-radius:14px;padding:11px;color:#ffffff;display:flex;flex-direction:column;gap:7px;box-sizing:border-box;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:0.92rem;font-weight:bold;color:#38bdf8;">📲 ຕິດຕັ້ງແອັບລົງໜ້າຈໍ</span>
                    <button type="button" id="pwa-sheet-close" style="background:#334155;color:#fff;border:none;border-radius:6px;padding:3px 8px;font-size:0.78rem;font-weight:bold;cursor:pointer;">✕ ປິດ</button>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                    <button type="button" id="pwa-btn-ios" style="padding:5px;border-radius:7px;border:none;font-size:0.78rem;font-weight:bold;cursor:pointer;"> iPhone (3 ຂັ້ນ)</button>
                    <button type="button" id="pwa-btn-android" style="padding:5px;border-radius:7px;border:none;font-size:0.78rem;font-weight:bold;cursor:pointer;">🤖 Android (4 ຂັ້ນ)</button>
                </div>

                <div id="pwa-inapp-panel" style="display:none;background:#0f172a;border:1px solid #f59e0b;border-radius:9px;padding:6px;text-align:center;">
                    <div id="pwa-inapp-text" style="font-size:0.7rem;color:#fbbf24;font-weight:bold;margin-bottom:4px;"></div>
                    <a id="pwa-open-external-btn" href="#" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:8px 10px;background:linear-gradient(90deg,#0284c7,#16a34a);color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;font-size:0.9rem;box-sizing:border-box;">
                        <img src="/pwa-192x192.png" alt="Logo" onerror="this.src='icon-192.png'" style="width:22px;height:22px;border-radius:50%;background:#fff;padding:1px;">
                        <span>ກົດເຂົ້າໄດ້ເລີຍເດີ</span>
                        <span>👆</span>
                    </a>
                </div>

                <div style="display:grid;grid-template-columns:1fr 82px;gap:6px;align-items:center;">
                    <div id="pwa-svg-preview"></div>
                    <div style="background:#0f172a;border:1px solid #475569;border-radius:8px;padding:5px 4px;text-align:center;height:106px;display:flex;flex-direction:column;justify-content:center;align-items:center;box-sizing:border-box;">
                        <div style="font-size:0.6rem;color:#94a3b8;margin-bottom:2px;">ໄອຄອນໜ້າໂຮມ</div>
                        <img src="/pwa-192x192.png" alt="Home App Icon" onerror="this.src='icon-192.png'" style="width:34px;height:34px;border-radius:8px;background:#fff;padding:2px;">
                        <div style="font-size:0.62rem;color:#fff;font-weight:bold;margin-top:3px;line-height:1.1;">Quiz ໃບຂັບຂີ່</div>
                    </div>
                </div>

                <div style="background:#0f172a;border-radius:8px;padding:7px;border:1px solid #334155;">
                    <div id="pwa-step-caption" style="font-size:0.75rem;line-height:1.32;color:#f8fafc;font-weight:bold;min-height:34px;"></div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;margin-top:5px;">
                        <button type="button" id="pwa-step-prev" style="padding:4px 7px;border-radius:6px;border:none;background:#334155;color:#fff;font-size:0.72rem;font-weight:bold;cursor:pointer;">◀ ກ່ອນ</button>
                        <button type="button" id="pwa-step-speak" style="flex:1;padding:4px 7px;border-radius:6px;border:none;background:#7e22ce;color:#fff;font-size:0.72rem;font-weight:bold;cursor:pointer;">🔊 ອ່ານຂັ້ນນີ້</button>
                        <button type="button" id="pwa-step-next" style="padding:4px 7px;border-radius:6px;border:none;background:#334155;color:#fff;font-size:0.72rem;font-weight:bold;cursor:pointer;">ຖັດ ▶</button>
                    </div>
                </div>

                <button type="button" id="pwa-one-tap-install" style="display:none;width:100%;padding:8px;border-radius:8px;border:none;background:#16a34a;color:#ffffff;font-size:0.85rem;font-weight:bold;cursor:pointer;">⚡ ຕິດຕັ້ງແອັບທັນທີ (1 ແຕະ)</button>
            </div>
        `;

        document.body.appendChild(sheet);

        document.getElementById('pwa-sheet-close').onclick = () => {
            localStorage.setItem(DISMISS_UNTIL_KEY, String(Date.now() + DISMISS_MS));
            sheet.style.display = 'none';
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        };

        document.getElementById('pwa-btn-ios').onclick = () => {
            activePlatform = 'ios';
            activeStep = 0;
            refreshSheet();
        };

        document.getElementById('pwa-btn-android').onclick = () => {
            activePlatform = 'android';
            activeStep = 0;
            refreshSheet();
        };

        document.getElementById('pwa-step-prev').onclick = () => {
            const list = activePlatform === 'ios' ? IOS_STEPS : ANDROID_STEPS;
            activeStep = (activeStep - 1 + list.length) % list.length;
            refreshSheet();
        };

        document.getElementById('pwa-step-next').onclick = () => {
            const list = activePlatform === 'ios' ? IOS_STEPS : ANDROID_STEPS;
            activeStep = (activeStep + 1) % list.length;
            refreshSheet();
        };

        document.getElementById('pwa-step-speak').onclick = () => {
            const list = activePlatform === 'ios' ? IOS_STEPS : ANDROID_STEPS;
            speakStep(list[activeStep]);
        };

        document.getElementById('pwa-one-tap-install').onclick = async () => {
            const ok = await pwaManager.promptOneTapInstall();
            if (ok) {
                sheet.style.display = 'none';
                alert('🎉 ຕິດຕັ້ງແອັບລົງໜ້າຈໍສຳເລັດແລ້ວ!');
            }
        };

        pwaManager.subscribe(refreshSheet);
        refreshSheet();
    }

    function refreshSheet() {
        const sheet = document.getElementById('pwa-install-sheet');
        if (!sheet) return;

        const state = pwaManager.getState();
        const list = activePlatform === 'ios' ? IOS_STEPS : ANDROID_STEPS;
        if (activeStep >= list.length) activeStep = 0;

        const iosBtn = document.getElementById('pwa-btn-ios');
        const androidBtn = document.getElementById('pwa-btn-android');
        iosBtn.style.background = activePlatform === 'ios' ? '#0284c7' : '#334155';
        iosBtn.style.color = activePlatform === 'ios' ? '#ffffff' : '#cbd5e1';
        androidBtn.style.background = activePlatform === 'android' ? '#16a34a' : '#334155';
        androidBtn.style.color = activePlatform === 'android' ? '#ffffff' : '#cbd5e1';

        const inAppPanel = document.getElementById('pwa-inapp-panel');
        if (state.inAppBrowser) {
            inAppPanel.style.display = 'block';
            document.getElementById('pwa-inapp-text').innerText =
                `ເປີດຜ່ານ ${state.inAppBrowser} — ກົດປຸ່ມເພື່ອເປີດອອກ Browser ຫຼັກ`;
            document.getElementById('pwa-open-external-btn').href = pwaManager.buildExternalBrowserUrl();
        } else {
            inAppPanel.style.display = 'none';
        }

        document.getElementById('pwa-svg-preview').innerHTML = renderPhoneSvg(activePlatform, activeStep);
        document.getElementById('pwa-step-caption').innerText = list[activeStep];
        document.getElementById('pwa-one-tap-install').style.display = state.canOneTapInstall ? 'block' : 'none';

        if (state.isInstalled || state.isStandalone) {
            sheet.style.display = 'none';
        }
    }

    async function checkInstalledRelatedApps() {
        if ('getInstalledRelatedApps' in navigator && typeof navigator.getInstalledRelatedApps === 'function') {
            try {
                const related = await navigator.getInstalledRelatedApps();
                if (Array.isArray(related) && related.length > 0) {
                    try {
                        localStorage.setItem(INSTALLED_FLAG_KEY, 'true');
                    } catch (_) {}
                    return true;
                }
            } catch (_) {}
        }
        return false;
    }

    async function openPWAModal(force) {
        ensureModalMounted();
        const state = pwaManager.getState();
        if (!force) {
            if (state.isStandalone || state.isInstalled || !state.isMobile) return;
            const foundRelated = await checkInstalledRelatedApps();
            if (foundRelated) return;
            const until = parseInt(localStorage.getItem(DISMISS_UNTIL_KEY) || '0', 10);
            if (Date.now() < until) return;
        }
        refreshSheet();
        document.getElementById('pwa-install-sheet').style.display = 'flex';
    }

    window.addEventListener('DOMContentLoaded', () => {
        ensureModalMounted();
        setTimeout(() => openPWAModal(false), 900);
    });
})();