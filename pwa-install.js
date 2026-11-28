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
        '1/3: ກົດປຸ່ມແຊ [↑] (ຢູ່ມຸມຂວາເທິງ ຂ້າງຊື່ເວັບ ຫຼື ແຖບລຸ່ມ) ຖ້າບໍ່ເຫັນເມນູໃຫ້ກົດ •••',
        '2/3: ເລື່ອນຫາແລ້ວກົດ [+] Add to Home Screen (ເພີ່ມໃສ່ໜ້າຈໍຫຼັກ)',
        '3/3: ກົດປຸ່ມ Add ຢູ່ມຸມຂວາເທິງ — ໜ້າຈໍຈະກັບໄປໜ້າໂຮມ ແລ້ວເຫັນໄອຄອນ Quiz ໃບຂັບຂີ່ ຂຶ້ນມາ'
    ];

    const ANDROID_STEPS = [
        '1/4: ກົດປຸ່ມເມນູ ⋮ ຢູ່ມຸມຂວາເທິງ ຫຼື ☰ ຢູ່ມຸມຂວາລຸ່ມ (ແລ້ວແຕ່ລຸ້ນ/Browser)',
        '2/4: ຖ້າມີໃຫ້ກົດ "ຕິດຕັ້ງແອັບ" (Install app) ເພື່ອຕິດຕັ້ງເປັນແອັບໂດຍກົງ',
        '3/4: ຖ້າບໍ່ມີຄຳວ່າຕິດຕັ້ງ ໃຫ້ເລືອກ "ເພີ່ມລົງໃນໜ້າຈໍຫຼັກ" / "ສ້າງທາງລັດ" / "ໜ້າຈໍຫຼັກ" / "ເພີ່ມອັດຕະໂນມັດ"',
        '4/4: ກົດຢືນຢັນ (ເພີ່ມ / Add) — ຈະເຫັນໜ້າຕ່າງຢືນຢັນ ແລ້ວໄອຄອນ Quiz ໃບຂັບຂີ່ ຈະຂຶ້ນຢູ່ໜ້າຈໍຫຼັກ'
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
            if (step === 2) {
                return `
                <svg viewBox="0 0 380 205" width="100%" height="196" style="display:block;border-radius:12px;background:#08101c;border:2px solid #38bdf8;">
                    <rect x="12" y="8" width="172" height="189" rx="16" fill="#1e293b" stroke="#f97316" stroke-width="2"/>
                    <rect x="20" y="16" width="156" height="22" rx="6" fill="#0f172a"/>
                    <text x="30" y="31" fill="#e2e8f0" font-size="11" font-weight="bold">Cancel</text>
                    <text x="98" y="31" fill="#ffffff" font-size="11.5" font-weight="bold" text-anchor="middle">Add to Home</text>
                    <rect x="136" y="18" width="36" height="18" rx="5" fill="#0284c7" stroke="#facc15" stroke-width="2"/>
                    <text x="154" y="30" fill="#ffffff" font-size="11" font-weight="bold" text-anchor="middle">Add</text>

                    <rect x="28" y="48" width="140" height="84" rx="10" fill="#334155"/>
                    <rect x="80" y="56" width="36" height="36" rx="8" fill="#ffffff"/>
                    <text x="98" y="79" fill="#0f172a" font-size="14" font-weight="bold" text-anchor="middle">Q</text>
                    <text x="98" y="106" fill="#ffffff" font-size="11.5" font-weight="bold" text-anchor="middle">Quiz ໃບຂັບຂີ່</text>
                    <text x="98" y="121" fill="#93c5fd" font-size="10" text-anchor="middle">quiz.app</text>
                    <text x="98" y="152" fill="#facc15" font-size="11" font-weight="bold" text-anchor="middle">ກົດ Add ມຸມຂວາເທິງ</text>
                    <text x="98" y="170" fill="#cbd5e1" font-size="10" text-anchor="middle">ເພື່ອສ້າງໄອຄອນສຳເລັດ</text>

                    <polygon points="189,102 201,94 201,110" fill="#4ade80"/>

                    <rect x="206" y="8" width="162" height="189" rx="16" fill="#0f172a" stroke="#22c55e" stroke-width="2"/>
                    <text x="287" y="27" fill="#4ade80" font-size="11.5" font-weight="bold" text-anchor="middle">ໜ້າໂຮມ iPhone</text>
                    <rect x="218" y="38" width="34" height="34" rx="8" fill="#1e293b"/>
                    <rect x="259" y="38" width="34" height="34" rx="8" fill="#1e293b"/>
                    <rect x="300" y="38" width="34" height="34" rx="8" fill="#1e293b"/>

                    <rect x="216" y="84" width="44" height="44" rx="10" fill="#ffffff" stroke="#22c55e" stroke-width="2.5"/>
                    <text x="238" y="112" fill="#0284c7" font-size="18" font-weight="bold" text-anchor="middle">Q</text>
                    <text x="238" y="141" fill="#ffffff" font-size="10.5" font-weight="bold" text-anchor="middle">Quiz ໃບຂັບຂີ່</text>

                    <rect x="268" y="84" width="34" height="34" rx="8" fill="#1e293b"/>
                    <rect x="310" y="84" width="34" height="34" rx="8" fill="#1e293b"/>
                    <text x="287" y="172" fill="#86efac" font-size="11" font-weight="bold" text-anchor="middle">ໄອຄອນຂຶ້ນໜ້າຈໍແລ້ວ!</text>
                </svg>`;
            }

            return `
            <svg viewBox="0 0 380 205" width="100%" height="196" style="display:block;border-radius:12px;background:#08101c;border:2px solid #38bdf8;">
                <rect x="74" y="6" width="232" height="193" rx="20" fill="#1e293b" stroke="#38bdf8" stroke-width="2.2"/>
                <rect x="86" y="16" width="208" height="28" rx="7" fill="#0f172a"/>
                <text x="96" y="34" fill="#f8fafc" font-size="12.5" font-weight="bold">Safari • quiz.app</text>
                <text x="232" y="35" fill="#38bdf8" font-size="15" font-weight="bold">[↑]</text>
                <text x="264" y="35" fill="#fbbf24" font-size="15" font-weight="bold">•••</text>

                <rect x="92" y="52" width="196" height="102" rx="11" fill="#334155"/>
                <text x="190" y="73" text-anchor="middle" fill="#38bdf8" font-size="13.5" font-weight="bold">iPhone / iPad (ຂັ້ນ ${step + 1}/3)</text>
                <rect x="102" y="82" width="176" height="27" rx="6" fill="${step === 1 ? '#14532d' : '#1e293b'}" stroke="${step === 1 ? '#4ade80' : '#475569'}" stroke-width="1.8"/>
                <text x="190" y="100" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="bold">[+] Add to Home Screen</text>
                <text x="190" y="125" text-anchor="middle" fill="#f1f5f9" font-size="11" font-weight="bold">ເພີ່ມລົງໃນໜ້າຈໍຫຼັກ</text>
                <text x="190" y="143" text-anchor="middle" fill="#fde047" font-size="10.5" font-weight="bold">(ບາງລຸ້ນກົດ [↑] ແລ້ວກົດ ••• ກ່ອນ)</text>

                <rect x="86" y="162" width="208" height="28" rx="7" fill="#0f172a"/>
                <text x="190" y="180" text-anchor="middle" fill="#38bdf8" font-size="14" font-weight="bold">←     →     [↑]     ⊞</text>

                ${step === 0 ? `
                    <circle cx="241" cy="30" r="12" fill="none" stroke="#facc15" stroke-width="2.6"/>
                    <circle cx="274" cy="30" r="12" fill="none" stroke="#fb923c" stroke-width="2.4"/>
                    <circle cx="206" cy="176" r="12" fill="none" stroke="#facc15" stroke-width="2.6"/>
                ` : ''}
                ${step === 1 ? `
                    <rect x="100" y="80" width="180" height="31" rx="7" fill="none" stroke="#22c55e" stroke-width="2.8"/>
                ` : ''}
            </svg>`;
        }

        if (step === 3) {
            return `
            <svg viewBox="0 0 380 205" width="100%" height="196" style="display:block;border-radius:12px;background:#08101c;border:2px solid #22c55e;">
                <rect x="12" y="8" width="172" height="189" rx="16" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
                <text x="98" y="29" fill="#38bdf8" font-size="12" font-weight="bold" text-anchor="middle">ໜ້າຢືນຢັນຕິດຕັ້ງ</text>
                <rect x="24" y="38" width="148" height="106" rx="10" fill="#0f172a" stroke="#475569" stroke-width="1.5"/>
                <rect x="78" y="46" width="40" height="40" rx="9" fill="#ffffff"/>
                <text x="98" y="72" fill="#0284c7" font-size="18" font-weight="bold" text-anchor="middle">Q</text>
                <text x="98" y="102" fill="#ffffff" font-size="12" font-weight="bold" text-anchor="middle">Quiz ໃບຂັບຂີ່</text>
                <text x="98" y="119" fill="#94a3b8" font-size="10.5" text-anchor="middle">ຕິດຕັ້ງ / ເພີ່ມທາງລັດ</text>
                <text x="98" y="134" fill="#fde047" font-size="10" font-weight="bold" text-anchor="middle">ກົດ ຕິດຕັ້ງ / ເພີ່ມ</text>

                <rect x="28" y="154" width="64" height="30" rx="7" fill="#334155"/>
                <text x="60" y="173" fill="#e2e8f0" font-size="11.5" font-weight="bold" text-anchor="middle">ຍົກເລີກ</text>
                <rect x="100" y="154" width="68" height="30" rx="7" fill="#16a34a" stroke="#facc15" stroke-width="2"/>
                <text x="134" y="173" fill="#ffffff" font-size="11.5" font-weight="bold" text-anchor="middle">ຕິດຕັ້ງ</text>

                <polygon points="189,102 201,94 201,110" fill="#4ade80"/>

                <rect x="206" y="8" width="162" height="189" rx="16" fill="#0f172a" stroke="#22c55e" stroke-width="2"/>
                <text x="287" y="27" fill="#4ade80" font-size="11.5" font-weight="bold" text-anchor="middle">ໜ້າໂຮມ Android</text>
                <rect x="218" y="38" width="34" height="34" rx="8" fill="#1e293b"/>
                <rect x="259" y="38" width="34" height="34" rx="8" fill="#1e293b"/>
                <rect x="300" y="38" width="34" height="34" rx="8" fill="#1e293b"/>

                <rect x="216" y="84" width="44" height="44" rx="10" fill="#ffffff" stroke="#22c55e" stroke-width="2.5"/>
                <text x="238" y="112" fill="#0284c7" font-size="18" font-weight="bold" text-anchor="middle">Q</text>
                <text x="238" y="141" fill="#ffffff" font-size="10.5" font-weight="bold" text-anchor="middle">Quiz ໃບຂັບຂີ່</text>

                <rect x="268" y="84" width="34" height="34" rx="8" fill="#1e293b"/>
                <rect x="310" y="84" width="34" height="34" rx="8" fill="#1e293b"/>
                <text x="287" y="172" fill="#86efac" font-size="11" font-weight="bold" text-anchor="middle">ໄອຄອນຂຶ້ນໜ້າຈໍແລ້ວ!</text>
            </svg>`;
        }

        return `
        <svg viewBox="0 0 380 205" width="100%" height="196" style="display:block;border-radius:12px;background:#08101c;border:2px solid #22c55e;">
            <rect x="74" y="6" width="232" height="193" rx="20" fill="#1e293b" stroke="#22c55e" stroke-width="2.2"/>
            <rect x="86" y="16" width="208" height="28" rx="7" fill="#0f172a"/>
            <text x="96" y="34" fill="#f8fafc" font-size="12.5" font-weight="bold">Android Browser</text>
            <text x="275" y="36" fill="#facc15" font-size="17" font-weight="bold">⋮</text>

            <rect x="92" y="52" width="196" height="102" rx="11" fill="#334155"/>
            <text x="190" y="72" text-anchor="middle" fill="#4ade80" font-size="13.5" font-weight="bold">Android (ຂັ້ນ ${step + 1}/4)</text>
            <text x="190" y="91" text-anchor="middle" fill="#ffffff" font-size="12" font-weight="bold">• ຕິດຕັ້ງແອັບ (Install app)</text>
            <text x="190" y="110" text-anchor="middle" fill="#fde047" font-size="11.5" font-weight="bold">• ເພີ່ມລົງໃນໜ້າຈໍຫຼັກ / ສ້າງທາງລັດ</text>
            <text x="190" y="128" text-anchor="middle" fill="#f1f5f9" font-size="11" font-weight="bold">• ໜ້າຈໍຫຼັກ / ເພີ່ມອັດຕະໂນມັດ</text>
            <text x="190" y="145" text-anchor="middle" fill="#93c5fd" font-size="10.5">(ຊື່ເມນູຕ່າງກັນຕາມລຸ້ນ ແລະ Browser)</text>

            <rect x="86" y="162" width="208" height="28" rx="7" fill="#0f172a"/>
            <text x="108" y="180" fill="#cbd5e1" font-size="12.5" font-weight="bold">←    ⌂</text>
            <text x="274" y="181" fill="#facc15" font-size="16" font-weight="bold">☰</text>

            ${step === 0 ? `
                <circle cx="279" cy="30" r="12" fill="none" stroke="#facc15" stroke-width="2.6"/>
                <circle cx="279" cy="176" r="12" fill="none" stroke="#facc15" stroke-width="2.6"/>
            ` : ''}
            ${step === 1 ? `
                <rect x="98" y="77" width="184" height="20" rx="5" fill="none" stroke="#22c55e" stroke-width="2.5"/>
            ` : ''}
            ${step === 2 ? `
                <rect x="98" y="97" width="184" height="36" rx="5" fill="none" stroke="#facc15" stroke-width="2.5"/>
            ` : ''}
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
                'background:#0284c7;color:#ffffff;border:none;border-radius:5px;padding:3px 7px;font-size:0.74rem;font-weight:bold;cursor:pointer;margin-left:auto;margin-right:6px;white-space:nowrap;';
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
            'display:none;position:fixed;inset:0;background:rgba(2,6,23,0.92);z-index:10060;justify-content:center;align-items:center;padding:8px;overflow:hidden;box-sizing:border-box;';

        sheet.innerHTML = `
            <div style="width:100%;max-width:450px;max-height:97dvh;overflow:hidden;background:#1e293b;border:2px solid #38bdf8;border-radius:14px;padding:12px;color:#ffffff;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span style="font-size:1.05rem;font-weight:bold;color:#38bdf8;">📲 ຕິດຕັ້ງແອັບລົງໜ້າຈໍ</span>
                    <button type="button" id="pwa-sheet-close" style="background:#334155;color:#fff;border:none;border-radius:7px;padding:5px 10px;font-size:0.88rem;font-weight:bold;cursor:pointer;">✕ ປິດ</button>
                </div>

                <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;">
                    <button type="button" id="pwa-btn-ios" style="padding:7px 8px;border-radius:8px;border:none;font-size:0.92rem;font-weight:bold;cursor:pointer;"> iPhone (3 ຂັ້ນ)</button>
                    <button type="button" id="pwa-btn-android" style="padding:7px 8px;border-radius:8px;border:none;font-size:0.92rem;font-weight:bold;cursor:pointer;">🤖 Android (4 ຂັ້ນ)</button>
                </div>

                <div id="pwa-inapp-panel" style="display:none;background:#0f172a;border:1.5px solid #f59e0b;border-radius:10px;padding:8px;text-align:center;">
                    <div id="pwa-inapp-text" style="font-size:0.84rem;color:#fbbf24;font-weight:bold;margin-bottom:6px;line-height:1.3;"></div>
                    <a id="pwa-open-external-btn" href="#" target="_blank" rel="noopener noreferrer" style="display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:11px 12px;background:linear-gradient(90deg,#0284c7,#16a34a);color:#ffffff;text-decoration:none;border-radius:9px;font-weight:bold;font-size:1.05rem;box-sizing:border-box;box-shadow:0 4px 10px rgba(0,0,0,0.35);">
                        <img src="/pwa-192x192.png" alt="Logo" onerror="this.src='icon-192.png'" style="width:28px;height:28px;border-radius:50%;background:#fff;padding:2px;">
                        <span>ກົດເຂົ້າໄດ້ເລີຍເດີ</span>
                        <span style="font-size:1.2rem;">👆</span>
                    </a>
                </div>

                <div style="display:grid;grid-template-columns:1fr 104px;gap:8px;align-items:center;">
                    <div id="pwa-svg-preview"></div>
                    <div style="background:#0f172a;border:1.5px solid #475569;border-radius:10px;padding:8px 6px;text-align:center;height:196px;display:flex;flex-direction:column;justify-content:center;align-items:center;box-sizing:border-box;">
                        <div style="font-size:0.78rem;color:#94a3b8;font-weight:bold;margin-bottom:6px;">ໄອຄອນໜ້າໂຮມ</div>
                        <img src="/pwa-192x192.png" alt="Home App Icon" onerror="this.src='icon-192.png'" style="width:56px;height:56px;border-radius:12px;background:#fff;padding:3px;">
                        <div style="font-size:0.86rem;color:#ffffff;font-weight:bold;margin-top:8px;line-height:1.2;">Quiz ໃບຂັບຂີ່</div>
                    </div>
                </div>

                <div style="background:#0f172a;border-radius:10px;padding:9px;border:1.5px solid #334155;">
                    <div id="pwa-step-caption" style="font-size:0.96rem;line-height:1.4;color:#f8fafc;font-weight:bold;min-height:48px;"></div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:8px;">
                        <button type="button" id="pwa-step-prev" style="padding:7px 11px;border-radius:7px;border:none;background:#334155;color:#fff;font-size:0.88rem;font-weight:bold;cursor:pointer;">◀ ກ່ອນ</button>
                        <button type="button" id="pwa-step-speak" style="flex:1;padding:7px 10px;border-radius:7px;border:none;background:#7e22ce;color:#fff;font-size:0.88rem;font-weight:bold;cursor:pointer;">🔊 ອ່ານຂັ້ນນີ້</button>
                        <button type="button" id="pwa-step-next" style="padding:7px 11px;border-radius:7px;border:none;background:#334155;color:#fff;font-size:0.88rem;font-weight:bold;cursor:pointer;">ຖັດ ▶</button>
                    </div>
                </div>

                <button type="button" id="pwa-one-tap-install" style="display:none;width:100%;padding:10px;border-radius:9px;border:none;background:#16a34a;color:#ffffff;font-size:0.98rem;font-weight:bold;cursor:pointer;">⚡ ຕິດຕັ້ງແອັບທັນທີ (1 ແຕະ)</button>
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