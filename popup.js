document.addEventListener('DOMContentLoaded', () => {
    // --- UI Element Selectors ---
    const searchPanel = document.getElementById('search-panel');
    const decisionPanel = document.getElementById('decision-panel');

    // Search Panel Elements
    const keywordInput = document.getElementById('keyword-input');
    const batchSizeSelect = document.getElementById('batch-size-select');
    const startBtn = document.getElementById('start-btn');

    // Decision Panel Elements
    const currentKeywordDisplay = document.getElementById('current-keyword-display');
    const resumeSizeSelect = document.getElementById('resume-size-select');
    const resumeBtn = document.getElementById('resume-btn');
    const recommendationsList = document.getElementById('recommendations-list');
    const recoBatchSizeSelect = document.getElementById('reco-batch-size-select');
    const startRecoBtn = document.getElementById('start-reco-btn');
    const resetBtn = document.getElementById('reset-btn'); // The new reset button

    // Status Display Elements
    const statusText = document.getElementById('status-text');
    const progressBar = document.getElementById('progress-bar');

    // --- Event Listeners ---

    startBtn.addEventListener('click', () => {
        const keyword = keywordInput.value.trim();
        const batchSize = parseInt(batchSizeSelect.value, 10);
        if (keyword && batchSize > 0) {
            chrome.runtime.sendMessage({ action: 'startSearch', keyword, batchSize });
        }
    });

    resumeBtn.addEventListener('click', () => {
        const batchSize = parseInt(resumeSizeSelect.value, 10);
        chrome.runtime.sendMessage({ action: 'resumeCurrent', batchSize });
    });

    startRecoBtn.addEventListener('click', () => {
        const selectedKeywords = Array.from(recommendationsList.querySelectorAll('input:checked')).map(input => input.value);
        const batchSize = parseInt(recoBatchSizeSelect.value, 10);
        if (selectedKeywords.length > 0) {
            chrome.runtime.sendMessage({ action: 'startNewKeywords', keywords: selectedKeywords, batchSize });
        }
    });

    // Listener for the new "Start Over" button
    resetBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'resetState' });
    });


    // --- UI Update Logic ---

    function updateUI(state) {
        if (!state) return;

        statusText.textContent = state.message || 'N/A';
        const progress = state.progress || { downloaded: 0, target: 0 };
        const percentage = progress.target > 0 ? Math.min(100, Math.round((progress.downloaded / progress.target) * 100)) : 0;
        progressBar.style.width = `${percentage}%`;
        progressBar.textContent = `${percentage}%`;

        switch (state.status) {
            case 'IDLE':
            case 'COMPLETE':
                searchPanel.classList.remove('hidden');
                decisionPanel.classList.add('hidden');
                keywordInput.value = ''; // Clear input for new session
                break;

            case 'RUNNING':
                searchPanel.classList.add('hidden');
                decisionPanel.classList.add('hidden');
                break;

            case 'WAITING_FOR_DECISION':
                searchPanel.classList.add('hidden');
                decisionPanel.classList.remove('hidden');
                populateDecisionPanel(state);
                break;

            default:
                searchPanel.classList.remove('hidden');
                decisionPanel.classList.add('hidden');
                break;
        }
    }

    function populateDecisionPanel(state) {
        const baseKeyword = state.baseKeyword || '';
        currentKeywordDisplay.textContent = baseKeyword;

        recommendationsList.innerHTML = '';
        const recommendations = state.recommendations || [];
        if (recommendations.length > 0) {
            recommendations.forEach(reco => {
                const item = document.createElement('div');
                item.className = 'reco-item';
                item.innerHTML = `<label><input type="checkbox" value="${reco}" checked> ${reco}</label>`; // Default to checked
                recommendationsList.appendChild(item);
            });
        } else {
            recommendationsList.innerHTML = '<em>No recommendations could be generated.</em>';
        }
    }

    // --- Backend Communication ---

    chrome.runtime.onMessage.addListener((request) => {
        if (request.action === 'statusUpdate') {
            updateUI(request.status);
        }
    });

    chrome.runtime.sendMessage({ action: 'getStatus' }, (response) => {
        if (chrome.runtime.lastError) {
            console.error("Could not get initial status:", chrome.runtime.lastError.message);
            updateUI({ status: 'IDLE', message: 'Ready to start.', progress: { downloaded: 0, target: 0 } });
        } else {
            updateUI(response);
        }
    });
});
