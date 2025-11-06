import { extension_settings } from '../../../extensions.js';
import { saveSettingsDebounced } from '../../../../script.js';

(function() {
    'use strict';

    const extensionName = 'PopupCopyButton';
    const STORAGE_KEY = 'popup_copy_clipboard';
    
    // 설정 초기화
    if (!extension_settings[extensionName]) {
        extension_settings[extensionName] = {
            historyLimit: 5,
            daepilHistory: [],
            jisiHistory: [] // 지시 히스토리
        };
    }

    const settings = extension_settings[extensionName];
    
    // 히스토리 배열 초기화 (없으면 생성)
    if (!settings.daepilHistory) {
        settings.daepilHistory = [];
    }
    if (!settings.jisiHistory) {
        settings.jisiHistory = [];
    }
    
    let observerInstance = null;
    let isObserving = false;
    let currentPopupType = null; // 'daepil' or 'jisi' (지시)
    let currentPopupInput = null;
    let currentPopupOkButton = null;

    // iOS 감지
    function isIOS() {
        return /iPad|iPhone|iPod/.test(navigator.userAgent) || 
               (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    // iOS 클립보드 저장
    function copyToStorageIOS(text) {
        try {
            localStorage.setItem(STORAGE_KEY, text);
            return true;
        } catch (err) {
            console.error('[Popup Copy Button] localStorage 저장 실패:', err);
            return false;
        }
    }

    // iOS 클립보드 읽기
    function pasteFromStorageIOS() {
        try {
            return localStorage.getItem(STORAGE_KEY) || null;
        } catch (err) {
            console.error('[Popup Copy Button] localStorage 읽기 실패:', err);
            return null;
        }
    }

    // iOS 클립보드 복사
    function copyToClipboardIOS(text) {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        
        document.body.appendChild(el);
        
        const editable = el.contentEditable;
        const readOnly = el.readOnly;
        
        el.contentEditable = 'true';
        el.readOnly = false;
        
        const range = document.createRange();
        range.selectNodeContents(el);
        
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        
        el.setSelectionRange(0, 999999);
        
        el.contentEditable = editable;
        el.readOnly = readOnly;
        
        const successful = document.execCommand('copy');
        document.body.removeChild(el);
        
        return successful;
    }

    // 클립보드 복사
    async function copyToClipboard(text) {
        if (isIOS()) {
            const clipboardSuccess = copyToClipboardIOS(text);
            const storageSuccess = copyToStorageIOS(text);
            return clipboardSuccess || storageSuccess;
        }
        
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (err) {
            console.warn('[Popup Copy Button] Clipboard API 실패:', err);
        }

        try {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.top = '0';
            textarea.style.left = '0';
            textarea.style.opacity = '0';
            
            document.body.appendChild(textarea);
            textarea.focus();
            textarea.select();
            
            const successful = document.execCommand('copy');
            document.body.removeChild(textarea);
            
            return successful;
        } catch (err) {
            console.error('[Popup Copy Button] execCommand 실패:', err);
            return false;
        }
    }

    // 클립보드 붙여넣기
    async function pasteFromClipboard() {
        if (isIOS()) {
            return pasteFromStorageIOS();
        }
        
        try {
            if (navigator.clipboard && navigator.clipboard.readText) {
                const text = await navigator.clipboard.readText();
                return text;
            }
        } catch (err) {
            console.warn('[Popup Copy Button] clipboard.readText 실패:', err);
            throw new Error('클립보드 읽기 권한이 없습니다.');
        }
        
        throw new Error('클립보드 API를 사용할 수 없습니다.');
    }

    // 팝업 타입 확인 (지시/대필)
    function detectPopupType(popup) {
        // 여러 방법으로 팝업 텍스트 찾기
        const popupText = popup.querySelector('.popup-text, #dialogue_popup_text, .popup-body, .popup-content');
        
        // 팝업 전체 텍스트도 확인
        const allText = popup.textContent || popup.innerText || '';
        
        let text = '';
        if (popupText) {
            text = popupText.textContent || popupText.innerText || '';
        }
        
        // 전체 텍스트와 찾은 텍스트를 합쳐서 확인
        const combinedText = (text + ' ' + allText).toLowerCase();
        
        // '대필'이 먼저 포함되어 있으면 대필로 판단 (대필이 지시보다 우선)
        if (combinedText.includes('대필')) {
            return 'daepil'; // 대필
        } else if (combinedText.includes('지시')) {
            return 'jisi'; // 지시
        }
        return null;
    }

    // 히스토리에 추가 (중복 제거)
    function addToHistory(type, text) {
        if (!text || !text.trim()) return;
        if (!type || (type !== 'daepil' && type !== 'jisi')) {
            console.error('[Popup Copy Button] 잘못된 히스토리 타입:', type);
            return;
        }
        
        // 히스토리 배열이 없으면 생성
        if (type === 'daepil' && !settings.daepilHistory) {
            settings.daepilHistory = [];
        }
        if (type === 'jisi' && !settings.jisiHistory) {
            settings.jisiHistory = [];
        }
        
        const history = type === 'daepil' ? settings.daepilHistory : settings.jisiHistory;
        const limit = settings.historyLimit || 5;
        const typeName = type === 'daepil' ? '대필' : '지시';

        // 중복 제거
        const trimmedText = text.trim();
        const existingIndex = history.findIndex(item => item.trim() === trimmedText);
        if (existingIndex !== -1) {
            // 기존 항목 제거
            history.splice(existingIndex, 1);
        }

        // 맨 앞에 추가 (최신이 위)
        history.unshift(trimmedText);

        // 제한 개수 초과 시 오래된 것부터 제거
        while (history.length > limit) {
            history.pop();
        }

        console.log(`[Popup Copy Button] ${typeName} 히스토리에 추가됨:`, {
            type,
            text: trimmedText.substring(0, 50),
            historyLength: history.length
        });

        // 설정 저장
        saveSettingsDebounced();
    }

    // 히스토리 모달 표시
    function showHistoryModal(type) {
        // 타입이 없으면 현재 팝업 타입 사용
        const modalType = type || currentPopupType;
        if (!modalType) {
            console.error('[Popup Copy Button] 히스토리 모달: 타입을 확인할 수 없습니다.');
            return;
        }
        
        console.log('[Popup Copy Button] 히스토리 모달 열기:', modalType);
        
        // 타입 검증
        if (modalType !== 'daepil' && modalType !== 'jisi') {
            console.error('[Popup Copy Button] 잘못된 모달 타입:', modalType);
            return;
        }
        
        const history = modalType === 'daepil' ? (settings.daepilHistory || []) : (settings.jisiHistory || []);
        const limit = settings.historyLimit || 5;
        const typeName = modalType === 'daepil' ? '대필' : '지시';
        
        console.log('[Popup Copy Button] 히스토리 데이터:', {
            modalType,
            typeName,
            historyLength: history.length,
            daepilHistoryLength: settings.daepilHistory?.length || 0,
            jisiHistoryLength: settings.jisiHistory?.length || 0,
            history: history.slice(0, 3)
        });

        // 기존 모달 제거
        const existingModal = document.getElementById('popup-copy-history-modal');
        if (existingModal) {
            existingModal.remove();
        }

        // 모달 생성
        const modal = document.createElement('div');
        modal.id = 'popup-copy-history-modal';
        modal.className = 'popup-copy-history-modal';
        
        modal.innerHTML = `
            <div class="popup-copy-history-content">
                <div class="popup-copy-history-header">
                    <h3>${typeName} 히스토리</h3>
                    <button class="popup-copy-history-close" aria-label="닫기">
                        <i class="fa-solid fa-times"></i>
                    </button>
                </div>
                <div class="popup-copy-history-body">
                    <div class="popup-copy-history-settings">
                        <label>
                            저장 개수:
                            <select class="popup-copy-history-limit">
                                <option value="5" ${limit === 5 ? 'selected' : ''}>5개</option>
                                <option value="10" ${limit === 10 ? 'selected' : ''}>10개</option>
                                <option value="15" ${limit === 15 ? 'selected' : ''}>15개</option>
                            </select>
                        </label>
                    </div>
                    <div class="popup-copy-history-list">
                        ${history.length > 0 
                            ? history.map((item, index) => `
                                <button class="popup-copy-history-item" data-index="${index}">
                                    ${item.length > 100 ? item.substring(0, 100) + '...' : item}
                                </button>
                            `).join('')
                            : '<div class="popup-copy-history-empty">히스토리가 없습니다.</div>'
                        }
                    </div>
                </div>
            </div>
        `;

        // dialog 요소 내부에 추가 (dialog의 stacking context 안에 배치)
        // 이렇게 하면 dialog 위에 표시됨
        const currentPopup = currentPopupInput?.closest('dialog.popup, .popup');
        if (currentPopup) {
            // dialog 내부에 추가
            currentPopup.appendChild(modal);
        } else {
            // dialog가 없으면 body에 추가
            document.body.appendChild(modal);
        }

        // 닫기 버튼
        modal.querySelector('.popup-copy-history-close').addEventListener('click', () => {
            modal.remove();
        });

        // 배경 클릭 시 닫기
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.remove();
            }
        });

        // 저장 개수 변경
        const limitSelect = modal.querySelector('.popup-copy-history-limit');
        limitSelect.addEventListener('change', (e) => {
            const newLimit = parseInt(e.target.value);
            settings.historyLimit = newLimit;
            
            // 현재 히스토리 제한 적용
            const currentHistory = modalType === 'daepil' ? (settings.daepilHistory || []) : (settings.jisiHistory || []);
            while (currentHistory.length > newLimit) {
                currentHistory.pop();
            }
            
            saveSettingsDebounced();
            
            // 모달 새로고침
            showHistoryModal(modalType);
        });

        // 히스토리 항목 클릭
        modal.querySelectorAll('.popup-copy-history-item').forEach(button => {
            button.addEventListener('click', () => {
                const index = parseInt(button.dataset.index);
                const text = history[index];
                
                console.log('[Popup Copy Button] 히스토리 항목 클릭:', { index, text: text?.substring(0, 50), modalType });
                
                if (text && currentPopupInput) {
                    // 입력 필드에 텍스트 삽입
                    const start = currentPopupInput.selectionStart || 0;
                    const end = currentPopupInput.selectionEnd || 0;
                    const currentValue = currentPopupInput.value || '';
                    
                    currentPopupInput.value = currentValue.substring(0, start) + text + currentValue.substring(end);
                    
                    const newPosition = start + text.length;
                    currentPopupInput.setSelectionRange(newPosition, newPosition);
                    currentPopupInput.focus();
                    
                    // 모달 닫기
                    modal.remove();
                    
                    toastr.success('텍스트가 입력되었습니다.');
                }
            });
        });
    }

    // 팝업에 버튼 추가
    async function addButtonsToPopup(popup) {
        const buttonControls = popup.querySelector('.popup-controls');
        const mainInput = popup.querySelector('.popup-input, #dialogue_popup_input');
        
        if (!buttonControls || !mainInput) {
            return;
        }

        // 팝업 타입 확인 (항상 다시 확인, DOM이 완전히 로드되지 않았을 수 있으므로 재시도)
        let popupType = null;
        let attempts = 0;
        const maxAttempts = 3;
        
        while (!popupType && attempts < maxAttempts) {
            popupType = detectPopupType(popup);
            if (!popupType && attempts < maxAttempts - 1) {
                // 잠시 대기 후 다시 시도
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            attempts++;
        }
        
        if (!popupType) {
            // 지시/대필이 아니면 기존 버튼 제거
            const existingButtons = popup.querySelectorAll('.popup-button-copy, .popup-button-paste, .popup-button-history');
            existingButtons.forEach(btn => btn.remove());
            const utilityGroup = popup.querySelector('.popup-copy-utility-buttons');
            const actionGroup = popup.querySelector('.popup-copy-action-buttons');
            if (utilityGroup) utilityGroup.remove();
            if (actionGroup) {
                // actionGroup의 버튼들을 원래 위치로 복원
                const okButton = actionGroup.querySelector('.popup-button-ok, #dialogue_popup_ok');
                const cancelButton = actionGroup.querySelector('.popup-button-cancel, #dialogue_popup_cancel');
                if (okButton) buttonControls.appendChild(okButton);
                if (cancelButton) buttonControls.appendChild(cancelButton);
                actionGroup.remove();
            }
            buttonControls.classList.remove('popup-copy-has-utility-buttons');
            return;
        }

        // 이미 버튼이 있으면 타입이 같은지 확인하고 업데이트
        const existingHistoryButton = popup.querySelector('.popup-button-history');
        if (existingHistoryButton) {
            const existingType = existingHistoryButton.getAttribute('data-popup-type');
            // 타입이 같아도 항상 currentPopupType과 currentPopupInput 업데이트
            if (existingType === popupType) {
                // 즉시 업데이트 (비동기 작업 전에)
                currentPopupType = popupType;
                currentPopupInput = mainInput;
                // data 속성도 업데이트 (혹시 모를 경우를 대비)
                existingHistoryButton.setAttribute('data-popup-type', popupType);
                return;
            } else {
                // 타입이 다르면 기존 버튼 제거하고 새로 생성
                const existingButtons = popup.querySelectorAll('.popup-button-copy, .popup-button-paste, .popup-button-history');
                existingButtons.forEach(btn => btn.remove());
                const utilityGroup = popup.querySelector('.popup-copy-utility-buttons');
                const actionGroup = popup.querySelector('.popup-copy-action-buttons');
                if (utilityGroup) utilityGroup.remove();
                if (actionGroup) {
                    const okButton = actionGroup.querySelector('.popup-button-ok, #dialogue_popup_ok');
                    const cancelButton = actionGroup.querySelector('.popup-button-cancel, #dialogue_popup_cancel');
                    if (okButton) buttonControls.appendChild(okButton);
                    if (cancelButton) buttonControls.appendChild(cancelButton);
                    actionGroup.remove();
                }
                buttonControls.classList.remove('popup-copy-has-utility-buttons');
            }
        }

        // 즉시 업데이트 (비동기 작업 전에)
        currentPopupType = popupType;
        currentPopupInput = mainInput;
        
        console.log('[Popup Copy Button] 팝업 타입 감지:', { popupType, popupText: (popup.textContent || '').substring(0, 100) });

        // 확인 버튼 찾기
        const okButton = buttonControls.querySelector('.popup-button-ok, #dialogue_popup_ok');
        currentPopupOkButton = okButton;

        // 확인 버튼 클릭 이벤트 감지 (히스토리 저장용)
        // capture 단계에서 처리하여 원래 이벤트를 방해하지 않음
        if (okButton && !okButton.dataset.historyListenerAdded) {
            okButton.dataset.historyListenerAdded = 'true';
            
            // 확인 버튼 클릭 시 히스토리 저장 (즉시 실행)
            const handleOkClick = (e) => {
                // 입력값을 즉시 읽어서 저장 (팝업이 닫히기 전에)
                const text = mainInput.value;
                console.log('[Popup Copy Button] 확인 버튼 클릭 감지:', { text: text.substring(0, 50), popupType });
                
                if (text && text.trim()) {
                    // 즉시 히스토리에 추가 (확인 버튼이 눌렸으므로 저장)
                    addToHistory(popupType, text);
                    console.log('[Popup Copy Button] 히스토리에 저장됨');
                }
            };
            
            // capture 단계에서 먼저 실행되도록
            okButton.addEventListener('click', handleOkClick, { capture: true });
            
            // result-control의 click 이벤트도 감지 (다른 방식으로 트리거될 수 있음)
            okButton.addEventListener('click', handleOkClick, { capture: false });
            
            // Enter 키로 확인하는 경우도 감지
            const handleEnterKey = (e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
                    // 확인 버튼이 포커스되어 있거나, 입력 필드에서 Enter를 누른 경우
                    const activeElement = document.activeElement;
                    const isOkButtonFocused = activeElement === okButton || 
                                           (activeElement.closest('.popup-controls') && 
                                            activeElement.classList.contains('result-control') &&
                                            activeElement.dataset.result === '1');
                    
                    if (isOkButtonFocused || (activeElement === mainInput && okButton.dataset.result === '1')) {
                        const text = mainInput.value;
                        console.log('[Popup Copy Button] Enter 키로 확인:', { text: text.substring(0, 50), popupType });
                        
                        if (text && text.trim()) {
                            // 즉시 히스토리에 추가
                            addToHistory(popupType, text);
                            console.log('[Popup Copy Button] 히스토리에 저장됨 (Enter)');
                        }
                    }
                }
            };
            
            mainInput.addEventListener('keydown', handleEnterKey);
            
            // 취소 버튼 클릭 감지 (저장하지 않도록 플래그 설정)
            const cancelButton = buttonControls.querySelector('.popup-button-cancel, #dialogue_popup_cancel');
            if (cancelButton && !cancelButton.dataset.historyListenerAdded) {
                cancelButton.dataset.historyListenerAdded = 'true';
                cancelButton.addEventListener('click', () => {
                    // 취소 버튼이 눌렸음을 표시 (저장하지 않음)
                    okButton.dataset.historyCancelled = 'true';
                    console.log('[Popup Copy Button] 취소 버튼 클릭 - 저장하지 않음');
                }, { capture: true });
            }
            
            // 팝업이 닫힐 때도 확인 (혹시 모를 경우 대비)
            // 단, 취소 버튼이 눌렸으면 저장하지 않음
            const handlePopupClose = () => {
                // 취소 버튼이 눌렸으면 저장하지 않음
                if (okButton.dataset.historyCancelled === 'true') {
                    console.log('[Popup Copy Button] 취소로 닫힘 - 저장하지 않음');
                    return;
                }
                
                // 팝업이 닫히기 직전에 한 번 더 확인
                const text = mainInput.value;
                if (text && text.trim() && !okButton.dataset.historySaved) {
                    // 이미 저장되지 않았다면 저장 (확인 버튼으로 닫힌 것으로 간주)
                    addToHistory(popupType, text);
                    okButton.dataset.historySaved = 'true';
                    console.log('[Popup Copy Button] 히스토리에 저장됨 (팝업 닫힘)');
                }
            };
            
            // 팝업의 close 이벤트 감지
            popup.addEventListener('close', handlePopupClose, { once: true });
        }

        // 복사 버튼
        const copyButton = document.createElement('div');
        copyButton.className = 'popup-button-copy menu_button';
        copyButton.setAttribute('tabindex', '0');
        copyButton.setAttribute('role', 'button');
        copyButton.innerHTML = '<i class="fa-solid fa-copy"></i>&nbsp;복사';

        copyButton.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            const textToCopy = mainInput.value;
            if (!textToCopy) {
                toastr.warning('복사할 내용이 없습니다.');
                return;
            }
            
            try {
                const success = await copyToClipboard(textToCopy);
                
                if (success) {
                    if (isIOS()) {
                        toastr.success('텍스트가 임시 저장되었습니다.');
                    } else {
                        toastr.success('텍스트가 클립보드에 복사되었습니다.');
                    }
                    
                    const originalHTML = copyButton.innerHTML;
                    copyButton.innerHTML = '<i class="fa-solid fa-check"></i>&nbsp;복사됨!';
                    setTimeout(() => {
                        copyButton.innerHTML = originalHTML;
                    }, 1500);
                } else {
                    throw new Error('복사 실패');
                }
                
            } catch (err) {
                console.error('[Popup Copy Button] 복사 실패:', err);
                toastr.error('복사에 실패했습니다.');
            }
        });

        // 붙여넣기 버튼
        const pasteButton = document.createElement('div');
        pasteButton.className = 'popup-button-paste menu_button';
        pasteButton.setAttribute('tabindex', '0');
        pasteButton.setAttribute('role', 'button');
        pasteButton.innerHTML = '<i class="fa-solid fa-paste"></i>&nbsp;붙여넣기';

        pasteButton.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            try {
                const text = await pasteFromClipboard();
                
                if (text) {
                    const isTextareaFocused = document.activeElement === mainInput;
                    
                    if (isTextareaFocused) {
                        const start = mainInput.selectionStart;
                        const end = mainInput.selectionEnd;
                        const currentValue = mainInput.value;
                        
                        mainInput.value = currentValue.substring(0, start) + text + currentValue.substring(end);
                        
                        const newPosition = start + text.length;
                        mainInput.setSelectionRange(newPosition, newPosition);
                        mainInput.focus();
                    } else {
                        mainInput.value += text;
                        mainInput.focus();
                        mainInput.setSelectionRange(mainInput.value.length, mainInput.value.length);
                    }
                    
                    toastr.success('텍스트가 붙여넣기되었습니다.');
                    
                    const originalHTML = pasteButton.innerHTML;
                    pasteButton.innerHTML = '<i class="fa-solid fa-check"></i>&nbsp;완료!';
                    setTimeout(() => {
                        pasteButton.innerHTML = originalHTML;
                    }, 1500);
                } else {
                    toastr.warning('붙여넣을 내용이 없습니다.');
                }
                
            } catch (err) {
                console.error('[Popup Copy Button] 붙여넣기 실패:', err);
                if (!isIOS()) {
                    toastr.error('붙여넣기 실패: ' + err.message);
                } else {
                    toastr.warning('저장된 텍스트가 없습니다.');
                }
            }
        });

        // 히스토리 버튼
        const historyButton = document.createElement('div');
        historyButton.className = 'popup-button-history menu_button';
        historyButton.setAttribute('tabindex', '0');
        historyButton.setAttribute('role', 'button');
        historyButton.setAttribute('title', '히스토리');
        historyButton.setAttribute('data-popup-type', popupType); // 타입을 data 속성에 저장
        historyButton.innerHTML = '<i class="fa-solid fa-clipboard"></i>';

        // 팝업과 타입을 클로저로 저장 (항상 올바른 참조)
        historyButton.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            // 클로저로 저장된 popupType을 즉시 사용 (가장 확실함)
            let currentType = popupType;
            
            // 추가 확인: 현재 팝업에서 타입을 동기적으로 한 번 더 확인
            const currentPopup = popup; // 클로저로 저장된 팝업
            const detectedType = detectPopupType(currentPopup);
            
            // 감지된 타입이 있으면 사용 (더 정확할 수 있음)
            if (detectedType && (detectedType === 'daepil' || detectedType === 'jisi')) {
                currentType = detectedType;
            }
            
            // data 속성도 업데이트 (다음 클릭을 위해)
            if (currentType && currentType !== historyButton.getAttribute('data-popup-type')) {
                historyButton.setAttribute('data-popup-type', currentType);
            }
            
            // 전역 변수도 즉시 업데이트
            currentPopupType = currentType;
            if (mainInput) {
                currentPopupInput = mainInput;
            }
            
            console.log('[Popup Copy Button] 히스토리 버튼 클릭:', { 
                closureType: popupType,
                detectedType: detectedType,
                finalType: currentType,
                popupText: (currentPopup?.textContent || '').substring(0, 50)
            });
            
            if (currentType && (currentType === 'daepil' || currentType === 'jisi')) {
                showHistoryModal(currentType);
            } else {
                console.error('[Popup Copy Button] 히스토리 타입을 확인할 수 없습니다:', currentType);
                toastr.error('히스토리 타입을 확인할 수 없습니다.');
            }
        });

        // 키보드 접근성
        [copyButton, pasteButton, historyButton].forEach(button => {
            button.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    button.click();
                }
            });
        });

        // popup-controls에 클래스 추가 (세로 배치용)
        buttonControls.classList.add('popup-copy-has-utility-buttons');
        
        // 버튼을 그룹으로 묶기
        const utilityButtonsGroup = document.createElement('div');
        utilityButtonsGroup.className = 'popup-copy-utility-buttons';
        utilityButtonsGroup.appendChild(copyButton);
        utilityButtonsGroup.appendChild(pasteButton);
        utilityButtonsGroup.appendChild(historyButton);
        
        // 확인/취소 버튼을 한 줄에 묶기
        const actionButtonsGroup = document.createElement('div');
        actionButtonsGroup.className = 'popup-copy-action-buttons';
        
        const cancelButton = buttonControls.querySelector('.popup-button-cancel, #dialogue_popup_cancel');
        
        // 버튼 추가 순서: utility 버튼 그룹 먼저
        if (okButton) {
            buttonControls.insertBefore(utilityButtonsGroup, okButton);
        } else {
            buttonControls.appendChild(utilityButtonsGroup);
        }
        
        // 확인/취소 버튼을 그룹에 추가 (원래 위치에서 이동)
        if (okButton && okButton.parentNode === buttonControls) {
            actionButtonsGroup.appendChild(okButton);
        }
        if (cancelButton && cancelButton.parentNode === buttonControls) {
            actionButtonsGroup.appendChild(cancelButton);
        }
        
        // 확인/취소 버튼 그룹 추가
        if (actionButtonsGroup.children.length > 0) {
            buttonControls.appendChild(actionButtonsGroup);
        }
        
    }

    // 팝업 확인 및 버튼 추가
    function checkAndAddButtons() {
        // 새로운 팝업 시스템 - 더 넓은 범위로 검색
        const popups1 = document.querySelectorAll('dialog.popup[open]');
        const popups2 = document.querySelectorAll('.popup');
        const allPopups = new Set([...popups1, ...popups2]);
        
        allPopups.forEach((popup) => {
            // display: none 체크를 더 유연하게
            const style = window.getComputedStyle(popup);
            const isVisible = style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
            
            if (!isVisible) {
                return;
            }
            
            const mainInput = popup.querySelector('.popup-input, #dialogue_popup_input');
            if (mainInput) {
                const inputStyle = window.getComputedStyle(mainInput);
                if (inputStyle.display !== 'none') {
                    // 비동기로 실행하되 await하지 않음 (성능상 문제 없음)
                    addButtonsToPopup(popup).catch(err => {
                        console.error('[Popup Copy Button] 버튼 추가 실패:', err);
                    });
                }
            }
        });

        // 구버전 팝업 시스템
        const oldPopup = document.getElementById('dialogue_popup');
        if (oldPopup) {
            const oldStyle = window.getComputedStyle(oldPopup);
            if (oldStyle.display !== 'none') {
                const shadowPopup = document.getElementById('shadow_popup');
                if (shadowPopup) {
                    const shadowStyle = window.getComputedStyle(shadowPopup);
                    if (shadowStyle.display !== 'none') {
                        addButtonsToPopup(oldPopup).catch(err => {
                            console.error('[Popup Copy Button] 버튼 추가 실패:', err);
                        });
                    }
                }
            }
        }
    }

    // 팝업 감지 시작
    function startObserving() {
        if (isObserving) return;

        let throttleTimer = null;

        observerInstance = new MutationObserver((mutations) => {
            const hasDialogChange = mutations.some(mutation => {
                return Array.from(mutation.addedNodes).some(node => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        return node.matches && (
                            node.matches('dialog.popup') || 
                            node.matches('.popup') ||
                            node.querySelector('dialog.popup') ||
                            node.querySelector('.popup') ||
                            node.id === 'dialogue_popup' ||
                            node.id === 'shadow_popup'
                        );
                    }
                    return false;
                });
            });

            if (!hasDialogChange) {
                // 속성 변경도 확인 (display 변경 등)
                const hasAttributeChange = mutations.some(mutation => {
                    if (mutation.type === 'attributes' && mutation.target) {
                        const target = mutation.target;
                        return (target.matches && (
                            target.matches('dialog.popup') ||
                            target.matches('.popup') ||
                            target.id === 'dialogue_popup' ||
                            target.id === 'shadow_popup'
                        ));
                    }
                    return false;
                });
                if (!hasAttributeChange) return;
            }

            if (throttleTimer) return;
            
            throttleTimer = setTimeout(() => {
                checkAndAddButtons();
                throttleTimer = null;
            }, 100);
        });

        observerInstance.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['style', 'open', 'class']
        });
        
        // 주기적으로도 체크 (팝업이 MutationObserver로 감지되지 않는 경우 대비)
        setInterval(() => {
            checkAndAddButtons();
        }, 1000);

        isObserving = true;
        console.log('[Popup Copy Button] 팝업 감지 시작');
    }

    // 팝업 감지 중지
    function stopObserving() {
        if (observerInstance) {
            observerInstance.disconnect();
            observerInstance = null;
            isObserving = false;
            console.log('[Popup Copy Button] 팝업 감지 중지');
        }
    }

    // 초기화
    function initialize() {
        try {
            checkAndAddButtons();
            startObserving();

            console.log('[Popup Copy Button] 초기화 완료 (iOS: ' + isIOS() + ')');
            toastr.success('팝업 복사/붙여넣기 버튼 로드 완료');

        } catch (error) {
            console.error('[Popup Copy Button] 초기화 오류:', error);
            toastr.error('[Popup Copy Button] 초기화 실패');
        }
    }

    window.addEventListener('beforeunload', () => {
        stopObserving();
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }

})();

