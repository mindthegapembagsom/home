/* MTG V4.5 – Places API (New). Optional, progressive enhancement. */
(() => {
  'use strict';
  const config = window.MTG_CONFIG || {};
  const key = String(config.googleMapsApiKey || '').trim();
  const diagnostic = window.MTG_GOOGLE_STATUS = {version:'4.5.4', configured: Boolean(key && !/INCOLLA|YOUR_|INSERISCI/i.test(key)), state:'initializing', fields:[], lastError:null, inputEvents:0, requests:0, library:'not-loaded'};
  function fail(stage, error) {
    diagnostic.state = stage;
    diagnostic.lastError = String(error?.message || error || 'Errore sconosciuto').split(key || '___NO_KEY___').join('[REDACTED]');
    console.warn('[MTG Google Places]', stage, diagnostic.lastError);
  }
  if (!diagnostic.configured) { fail('missing-key', 'Chiave googleMapsApiKey assente nel config.js'); return; }
  let authError=null, activeReject=null, libraryPromise, loaderScript;
  const previousAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => {
    authError = new Error('Autenticazione Google Maps fallita: controlla la console.');
    fail('auth-error',authError); activeReject?.(authError);
    if(typeof previousAuthFailure==='function') previousAuthFailure();
  };
  diagnostic.state='ready-to-search';
  const handlers = new WeakMap();
  function bounded(promise, {message, ms=12000}) { if(typeof message!=='string'||!Number.isFinite(ms)||ms<=0) throw new TypeError('Invalid timeout configuration'); let t; return Promise.race([promise,new Promise((_,reject)=>{t=setTimeout(()=>reject(new Error(message)),ms)})]).finally(()=>clearTimeout(t)); }
  // Same direct loader and Places namespace as the successful test-google.html.
  function loadPlaces() {
    if (authError) return Promise.reject(authError);
    if (window.google?.maps?.places?.AutocompleteSuggestion) {
      diagnostic.library='loaded'; return Promise.resolve(window.google.maps.places);
    }
    if (libraryPromise) return libraryPromise;
    diagnostic.state='loading-library'; diagnostic.library='loading-script';
    libraryPromise=bounded(new Promise((resolve,reject)=>{
      activeReject=reject;
      window.mtgStandaloneReady=()=>{
        diagnostic.library='callback-received';
        if(authError) {reject(authError);return;}
        const places=window.google?.maps?.places;
        if(!places?.AutocompleteSuggestion) {reject(new Error('Callback ricevuta, ma Places non disponibile.'));return;}
        resolve(places);
      };
      const script=loaderScript=document.createElement('script');
      script.async=true;
      script.onload=()=>{diagnostic.scriptDownloaded=true;};
      script.onerror=()=>reject(new Error('Errore di rete o blocco del caricamento maps.googleapis.com.'));
      script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key,v:'weekly',loading:'async',libraries:'places',callback:'mtgStandaloneReady',language:'it',region:'IT'});
      document.head.appendChild(script);
    }),{ms:15000,message:'Timeout: Google non ha completato il caricamento entro 15 secondi.'}).then(places=>{
      diagnostic.library='loaded'; diagnostic.state='library-loaded'; return places;
    }).catch(error=>{diagnostic.library='error';fail(authError?'auth-error':'load-error',error);loaderScript?.remove();libraryPromise=null;throw error;}).finally(()=>{activeReject=null;});
    return libraryPromise;
  }
  async function fetchSuggestions(query) {
    const places=await loadPlaces();
    if(authError) throw authError;
    diagnostic.state='requesting'; diagnostic.requests++;
    // Identical request parameters to the verified standalone test.
    const result=await bounded(places.AutocompleteSuggestion.fetchAutocompleteSuggestions({input:query,includedRegionCodes:['it'],language:'it',region:'it'}),{ms:12000,message:'Timeout Google Places autocomplete'});
    if(authError) throw authError;
    diagnostic.state='suggestions-received'; diagnostic.lastError=null;
    diagnostic.suggestionCount=(result.suggestions||[]).length;
    return result;
  }
  const selector = '#n42Address,#q43Address,#hAddress,#simpleAddress,input[data-missing="address"]';
  let serial = 0;
  function enhance(input) {
    if (handlers.has(input)) return;
    const hadFocus = document.activeElement===input;
    input.dataset.mtgPlaces = '1';
    if(!diagnostic.fields.includes(input.id || input.dataset.missing || 'address')) diagnostic.fields.push(input.id || input.dataset.missing || 'address');
    const wrapper = document.createElement('div'); wrapper.className = 'mtg-places-field';
    input.before(wrapper); wrapper.append(input); if(hadFocus) input.focus({preventScroll:true});
    const popup = document.createElement('div'); popup.className='mtg-places-menu'; popup.hidden=true;
    const options = document.createElement('div'); options.id = 'mtg-places-list-'+(++serial); options.setAttribute('role','listbox');
    const attribution = document.createElement('div'); attribution.className='mtg-places-attribution'; attribution.translate=false; attribution.textContent='Google Maps';
    popup.append(options, attribution); wrapper.append(popup);
    input.setAttribute('autocomplete','off'); input.setAttribute('role','combobox'); input.setAttribute('aria-autocomplete','list'); input.setAttribute('aria-controls',options.id); input.setAttribute('aria-expanded','false');
    let timer, blurTimer, seq=0, items=[], index=-1, selecting=false;
    function close(reset=false) {clearTimeout(timer); ++seq; popup.hidden=true; items=[]; index=-1; options.replaceChildren(); input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant');}
    function status(message) {options.replaceChildren();const el=document.createElement('div');el.className='mtg-places-status';el.textContent=message;options.append(el);attribution.hidden=true;popup.hidden=false;input.setAttribute('aria-expanded','true');}
    function highlight(i){index=i;Array.from(options.children).forEach((el,j)=>{el.setAttribute('aria-selected',String(i===j));if(i===j) input.setAttribute('aria-activedescendant',el.id)});if(i<0)input.removeAttribute('aria-activedescendant');}
    async function choose(prediction) {
      if(selecting || !input.isConnected) return;
      selecting=true; const original=input.value; close(true); const revision=seq;
      const selectedLabel=prediction.text.toString();
      let address;
      try {const place=prediction.toPlace();await bounded(place.fetchFields({fields:['formattedAddress']}),{ms:10000,message:'Timeout dettagli indirizzo'});address=place.formattedAddress || selectedLabel;}
      catch (error) {fail('details-error',error);address=selectedLabel;}
      selecting=false;
      if(!input.isConnected || seq!==revision || input.value!==original) return;
      input.value=address; close(true);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      if(input.id==='n42Address') input.form?.requestSubmit();
    }
    async function suggest(query, revision){
      try {
        const result=await fetchSuggestions(query);
        if(!input.isConnected || revision!==seq) return;
        items=(result.suggestions||[]).map(x=>x.placePrediction).filter(Boolean).slice(0,5);
        options.replaceChildren();index=-1;input.removeAttribute('aria-activedescendant');
        if(!items.length){status('Nessun suggerimento. Puoi proseguire con l’indirizzo digitato.');return;}
        items.forEach((prediction,i)=>{const el=document.createElement('div');el.id=options.id+'-'+i;el.className='mtg-places-option';el.setAttribute('role','option');el.setAttribute('aria-selected','false');el.textContent=prediction.text.toString();el.addEventListener('pointerdown',e=>e.preventDefault());el.addEventListener('click',()=>choose(prediction));options.append(el)});
        attribution.hidden=false;popup.hidden=false;input.setAttribute('aria-expanded','true');
      } catch (error) { if(diagnostic.library!=='error' && diagnostic.state!=='auth-error') fail('autocomplete-error',error); if(input.isConnected && revision===seq && document.activeElement===input) status('Suggerimenti non disponibili. Puoi continuare a digitare.'); }
    }
    handlers.set(input,()=>{diagnostic.inputEvents++;diagnostic.state='input-detected';diagnostic.lastError=null;selecting=false;close();const query=input.value.trim();if(query.length<3){diagnostic.state='waiting-for-characters';return;}const revision=seq;diagnostic.state='debouncing';timer=setTimeout(()=>suggest(query,revision),350);});
    input.addEventListener('keydown',e=>{if(e.key==='Escape'){close(true);return;}if(selecting&&e.key==='Enter'){e.preventDefault();return;}if(popup.hidden||!items.length)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();highlight(e.key==='ArrowDown'?(index+1)%items.length:(index<=0?items.length-1:index-1));}else if(e.key==='Enter'&&index>=0){e.preventDefault();choose(items[index]);}});
    input.addEventListener('focus',()=>clearTimeout(blurTimer));
    input.addEventListener('blur',()=>{blurTimer=setTimeout(()=>{if(!selecting && document.activeElement!==input)close(true)},150)});
  }
  function scan(){document.querySelectorAll(selector).forEach(enhance)}
  document.addEventListener('input',e=>{const el=e.target;if(!el?.matches?.(selector))return;try{enhance(el);handlers.get(el)?.();}catch(err){fail('field-error',err)}},true);
  window.MTG_GOOGLE_TEST=async function(query='Via Molino delle Armi Milano'){
    try {const result=await fetchSuggestions(query);return {...diagnostic,suggestions:(result.suggestions||[]).map(s=>s.placePrediction?.text?.toString()).filter(Boolean)};}
    catch(e){if(diagnostic.library!=='error'&&diagnostic.state!=='auth-error')fail('autocomplete-error',e);return {...diagnostic};}
  };
  const observer=new MutationObserver(scan);observer.observe(document.body,{childList:true,subtree:true});scan();
})();
