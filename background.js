chrome.runtime.onInstalled.addListener(() => { 
     // 清理掉之前所有可能导致冲突的伪装规则 
     chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 2, 3, 4, 5] }); 
 }); 
  
 // --- Globals & State Manager --- 
 let downloadQueue = []; 
 let activeDownloads = 0; 
 const MAX_CONCURRENT_DOWNLOADS = 5; 
 const initialState = { status: 'IDLE', message: 'Ready to start.', baseKeyword: null, activeKeywords: [], progress: { downloaded: 0, target: 0 }, recommendations: [], keywordDetails: {} }; 
 let taskState = { ...initialState }; 
  
 function resetState() { 
     taskState = { ...initialState }; 
     downloadQueue = []; 
     activeDownloads = 0; 
     updateStatus('Ready to start.');  
 } 
  
 function updateStatus(message) { 
     if (message) taskState.message = message; 
     let totalDownloaded = 0, totalTarget = 0; 
     Object.values(taskState.keywordDetails).forEach(d => { totalDownloaded += d.downloadCounter; totalTarget += d.currentTarget; }); 
     taskState.progress = { downloaded: totalDownloaded, target: totalTarget }; 
     chrome.runtime.sendMessage({ action: 'statusUpdate', status: taskState }).catch(e => {}); 
 } 
  
 // --- Listeners for UI Actions --- 
 chrome.runtime.onMessage.addListener((request, sender, sendResponse) => { 
     const actions = { 
         startSearch: () => { 
             resetState(); 
             taskState.status = 'RUNNING'; 
             taskState.baseKeyword = request.keyword; 
             taskState.activeKeywords = [request.keyword]; 
             actions.addKeywords([request.keyword], request.batchSize); 
             updateStatus(`Starting: "${request.keyword}"...`); 
             startAggregateSearch(); 
         }, 
         resumeCurrent: () => { 
             taskState.status = 'RUNNING'; 
             const details = taskState.keywordDetails[taskState.baseKeyword]; 
             if (details) { 
                 details.currentTarget += request.batchSize; 
                 Object.values(details.sources).forEach(s => s.complete = false); 
             } 
             updateStatus(`Resuming: "${taskState.baseKeyword}"...`); 
             startAggregateSearch(); 
         }, 
         startNewKeywords: () => { 
             const oldBase = taskState.baseKeyword; 
             resetState(); 
             taskState.baseKeyword = oldBase; 
             taskState.status = 'RUNNING'; 
             taskState.activeKeywords = request.keywords; 
             actions.addKeywords(request.keywords, request.batchSize); 
             updateStatus(`Branching out: ${request.keywords.length} new keywords...`); 
             startAggregateSearch(); 
         }, 
         addKeywords: (keywords, batchSize) => { 
             keywords.forEach(keyword => { 
                 taskState.keywordDetails[keyword] = { 
                     downloadCounter: 0, 
                     currentTarget: batchSize, 
                     sources: {  
                         wikimedia: { offset: 0, complete: false },  
                         unsplash: { page: 1, complete: false }, 
                         baiduBaike: { complete: false }, 
                         pixabay: { page: 1, complete: false }  
                     } 
                 }; 
             }); 
         }, 
         resetState: () => resetState(), 
         getStatus: () => sendResponse(taskState) 
     }; 
  
     if (actions[request.action]) actions[request.action](); 
     if (request.action !== 'getStatus') sendResponse(taskState); 
     return true; 
 }); 
  
 function generateRecommendations(baseKeyword) { 
     if (!baseKeyword) return []; 
     const dimensions = ["特写", "细节纹理", "高清实景", "不同角度", "游戏概念图", "自然环境", "复原图"]; 
     return dimensions.slice(0, 6).map(mod => `${baseKeyword.split(',')[0].trim()} ${mod}`); 
 } 
  
 // --- True Serial Waterfall Engine --- 
 async function startAggregateSearch() { 
     if (taskState.status !== 'RUNNING') return; 
     for (const keyword of taskState.activeKeywords) { 
         if (taskState.status !== 'RUNNING') break; 
         await searchForKeyword(keyword); 
     } 
 } 
  
 async function searchForKeyword(keyword) { 
     const d = taskState.keywordDetails[keyword]; 
     if (!d || d.downloadCounter >= d.currentTarget || taskState.status !== 'RUNNING') return; 
  
     // 绝对纯净的四大图库 
     const sources = [ 
         { name: 'Wiki', search: searchWikimedia, state: d.sources.wikimedia }, 
         { name: 'Unsplash', search: searchUnsplash, state: d.sources.unsplash }, 
         { name: 'Baidu Encyclopedia', search: searchBaiduBaike, state: d.sources.baiduBaike }, 
         { name: 'Pixabay', search: searchPixabay, state: d.sources.pixabay }, 
     ]; 
  
     for (const source of sources) { 
         if (d.downloadCounter >= d.currentTarget || taskState.status !== 'RUNNING') break; 
          
         if (!source.state.complete) { 
             try { 
                 updateStatus(`[${source.name}] Searching "${keyword}"...`); 
                 await source.search(keyword); 
                  
                 // 引擎的“呼吸”节拍 
                 if (downloadQueue.length > 0) { 
                     return;  
                 } 
             } catch (e) { 
                 console.warn(`[${source.name}] failed.`, e); 
             } 
         } 
     } 
     checkIfAllWorkIsFinished(); 
 } 
  
 // --- Defensive API Parsing & Helpers --- 
 async function fetchAs(url, type, headers = {}) { 
     try { 
         const response = await fetch(url, { headers }); 
         if (!response.ok) return null; 
         if (type === 'json') { 
             try { return await response.json(); } catch (e) { return null; } 
         } 
         return await response.text(); 
     } catch (e) { return null; } 
 } 
  
 const CDN_WHITELIST = ['wikimedia.org', 'bcebos.com', 'pixabay.com', 'unsplash.com']; 
 function isUrlSafe(url) { 
     try { 
         const host = new URL(url).hostname; 
         return CDN_WHITELIST.some(domain => host === domain || host.endsWith('.' + domain)); 
     } catch (e) { return false; } 
 } 
 function getExtensionFromUrl(url) {  
     try {  
         const path = new URL(url).pathname;  
         const match = path.match(/\.(jpg|jpeg|png|gif|webp)$/i);  
         return match ? match[0] : '.jpg';  
     } catch (e) { return '.jpg'; }  
 } 
  
 // --- Parsers --- 
  
 async function searchWikimedia(keyword) { 
     const details = taskState.keywordDetails[keyword]; 
     const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(keyword)}&gsrnamespace=6&gsrlimit=50&prop=imageinfo&iiprop=url&format=json&origin=*&gsroffset=${details.sources.wikimedia.offset}`; 
     const data = await fetchAs(url, 'json'); 
     details.sources.wikimedia.offset += 50; 
     if (!data?.query?.pages) { details.sources.wikimedia.complete = true; return; } 
     const images = Object.values(data.query.pages).map(p => p.imageinfo?.[0]?.url).filter(Boolean); 
     const safeImages = [...new Set(images)].filter(isUrlSafe); 
     if (safeImages.length === 0) { if(images.length > 0) details.sources.wikimedia.complete = true; return; } 
     enqueueImages(safeImages, keyword); 
 } 
  
 async function searchUnsplash(keyword) { 
     const details = taskState.keywordDetails[keyword]; 
     const url = `https://unsplash.com/s/photos/${encodeURIComponent(keyword)}?page=${details.sources.unsplash.page}`; 
     const html = await fetchAs(url, 'text'); 
     if (!html) { details.sources.unsplash.complete = true; return; } 
      
     // 暴力提取高质量外网图 
     const regex = /https:\/\/images\.unsplash\.com\/photo-[a-zA-Z0-9-]+/g; 
     const matches = html.match(regex) || []; 
     if (matches.length === 0) { details.sources.unsplash.complete = true; return; } 
      
     const safeImages = [...new Set(matches)].map(img => img + '?q=80&w=1920').filter(isUrlSafe); 
     if (safeImages.length === 0) { details.sources.unsplash.complete = true; return; } 
     enqueueImages(safeImages, keyword); 
     details.sources.unsplash.page++; 
 } 
  
 async function searchBaiduBaike(keyword) { 
     const details = taskState.keywordDetails[keyword]; 
     const url = `https://baike.baidu.com/item/${encodeURIComponent(keyword)}`; 
     const html = await fetchAs(url, 'text'); 
     details.sources.baiduBaike.complete = true; 
     if (!html) return; 
     const cleanedHtml = html.replace(/\\\//g, '/'); 
     const regex = /(https?:\/\/bkimg\.cdn\.bcebos\.com\/(?:pic|smart)\/[a-zA-Z0-9\-_]+)/gi; 
     const matches = cleanedHtml.match(regex) || []; 
     const safeImages = [...new Set(matches)].filter(isUrlSafe); 
     if (safeImages.length === 0) return; 
     enqueueImages(safeImages, keyword); 
 } 
  
 async function searchPixabay(keyword) { 
     const details = taskState.keywordDetails[keyword]; 
     const url = `https://pixabay.com/images/search/${encodeURIComponent(keyword)}/?pagi=${details.sources.pixabay.page}`; 
     const html = await fetchAs(url, 'text'); 
     if (!html) { details.sources.pixabay.complete = true; return; } 
     const regex = /https:\/\/cdn\.pixabay\.com\/photo\/[^"'\\]+/g; 
     const matches = html.match(regex) || []; 
     if (matches.length === 0) { details.sources.pixabay.complete = true; return; } 
     const safeImages = [...new Set(matches.map(img => img.replace(/\\/g, '').replace('_640.', '_1280.')))].filter(isUrlSafe); 
     if (safeImages.length === 0) { details.sources.pixabay.complete = true; return; } 
     enqueueImages(safeImages, keyword); 
     details.sources.pixabay.page++; 
 } 
  
 // --- Download Queue & State Transition --- 
 function enqueueImages(images, keyword) { 
     const details = taskState.keywordDetails[keyword]; 
     if (!details) return; 
     for (const imageUrl of images) { 
         if (details.downloadCounter + downloadQueue.filter(t => t.keyword === keyword).length >= details.currentTarget) break; 
         downloadQueue.push({ url: imageUrl, keyword }); 
     } 
     processDownloadQueue(); 
 } 
  
 function processDownloadQueue() { 
     if (taskState.status !== 'RUNNING') return; 
     while (activeDownloads < MAX_CONCURRENT_DOWNLOADS && downloadQueue.length > 0) { 
         const task = downloadQueue.shift(); 
         if (task) { 
             const details = taskState.keywordDetails[task.keyword]; 
             if (details && details.downloadCounter < details.currentTarget) { 
                 activeDownloads++; 
                 startDownload(task); 
             } 
         } 
     } 
     checkIfAllWorkIsFinished(); 
 } 
  
 function startDownload({ url, keyword }) { 
     const sanitizedKeyword = keyword.replace(/[\\/:*?"<>|]/g, '-'); 
     const ext = getExtensionFromUrl(url); 
     const filename = `InspirationEngine/${sanitizedKeyword}/${Date.now()}_${Math.random().toString(36).substring(7)}${ext}`; 
  
     chrome.downloads.download({ url, filename, saveAs: false }, (downloadId) => { 
         activeDownloads--; 
         if (downloadId) { 
             if(taskState.keywordDetails[keyword]) { 
                 taskState.keywordDetails[keyword].downloadCounter++; 
                 updateStatus(); 
             } 
         } else { 
             console.error(`Download failed for ${url}:`, chrome.runtime.lastError?.message); 
         } 
         checkIfAllWorkIsFinished(); 
         processDownloadQueue(); 
     }); 
 } 
  
 // --- The Core Engine Driver --- 
 function checkIfAllWorkIsFinished() { 
     if (taskState.status !== 'RUNNING' || activeDownloads > 0 || downloadQueue.length > 0) { 
         return; 
     } 
  
     const allTargetsMet = taskState.activeKeywords.every(kw => { 
         const d = taskState.keywordDetails[kw]; 
         return !d || d.downloadCounter >= d.currentTarget; 
     }); 
  
     const allSourcesExhausted = taskState.activeKeywords.every(kw => { 
         const d = taskState.keywordDetails[kw]; 
         return !d || Object.values(d.sources).every(s => s.complete) 
     }); 
  
     if (allTargetsMet || allSourcesExhausted) { 
         taskState.status = 'WAITING_FOR_DECISION'; 
         taskState.recommendations = generateRecommendations(taskState.baseKeyword); 
         const message = allTargetsMet ? 'Batch complete!' : 'Sources exhausted.'; 
         updateStatus(`${message} Choose your next step or start over.`); 
     } else { 
         startAggregateSearch(); 
     } 
 }