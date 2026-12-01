/* MTG V4.5 – Places API (New). Optional, progressive enhancement. */
(() => {
  'use strict';
  const config = window.MTG_CONFIG || {};
  const key = String(config.googleMapsApiKey || '').trim();
  const diagnostic = window.MTG_GOOGLE_STATUS = {version:'4.5.1', configured: Boolean(key && !/INCOLLA|YOUR_|INSERISCI/i.test(key)), state:'initializing', fields:[], lastError:null};
  function fail(stage, error) {
    diagnostic.state = stage;
    diagnostic.lastError = String(error?.message || error || 'Errore sconosciuto').split(key || '___NO_KEY___').join('[REDACTED]');
    console.warn('[MTG Google Places]', stage, diagnostic.lastError);
  }
  if (!diagnostic.configured) { fail('missing-key', 'Chiave googleMapsApiKey assente nel config.js'); return; }
  const previousAuthFailure = window.gm_authFailure;
  window.gm_authFailure = () => { fail('auth-error', 'Autenticazione Google Maps fallita: controlla gli errori Google nella console e le restrizioni della chiave.'); if(typeof previousAuthFailure==='function') previousAuthFailure(); };
  diagnostic.state='ready-to-search';
  let libraryPromise;
  function loadPlaces() {
    if (libraryPromise) return libraryPromise;
    libraryPromise = new Promise((resolve, reject) => {
      if (window.google?.maps?.importLibrary) { resolve(); return; }
      const callback = '__mtgGooglePlacesReady';
      const script = document.createElement('script');
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) { reject(error); } else resolve();
      };
      const timeout = setTimeout(() => finish(new Error('Google Maps timeout')), 15000);
      window[callback] = () => finish();
      script.onerror = () => finish(new Error('Google Maps non disponibile'));
      const params = new URLSearchParams({key, loading:'async', v:'weekly', language:'it', region:'IT', callback});
      script.src = 'https://maps.googleapis.com/maps/api/js?' + params;
      script.async = true;
      document.head.appendChild(script);
    }).then(() => google.maps.importLibrary('places')).then(lib=>{diagnostic.state='library-loaded'; return lib;}).catch(error=>{fail('load-error',error);libraryPromise=null;throw error;});
    return libraryPromise;
  }
  const selector = '#n42Address,#q43Address,#hAddress,#simpleAddress,input[data-missing="address"]';
  let serial = 0;
  function enhance(input) {
    if (input.dataset.mtgPlaces) return;
    input.dataset.mtgPlaces = '1';
    if(!diagnostic.fields.includes(input.id || input.dataset.missing || 'address')) diagnostic.fields.push(input.id || input.dataset.missing || 'address');
    const wrapper = document.createElement('div'); wrapper.className = 'mtg-places-field';
    input.before(wrapper); wrapper.append(input);
    const popup = document.createElement('div'); popup.className='mtg-places-menu'; popup.hidden=true;
    const options = document.createElement('div'); options.id = 'mtg-places-list-'+(++serial); options.setAttribute('role','listbox');
    const attribution = document.createElement('div'); attribution.className='mtg-places-attribution'; attribution.translate=false; attribution.textContent='Google Maps';
    popup.append(options, attribution); wrapper.append(popup);
    input.setAttribute('autocomplete','off'); input.setAttribute('role','combobox'); input.setAttribute('aria-autocomplete','list'); input.setAttribute('aria-controls',options.id); input.setAttribute('aria-expanded','false');
    let timer, blurTimer, token, seq=0, items=[], index=-1, selecting=false;
    function close(reset=false) {clearTimeout(timer); ++seq; popup.hidden=true; items=[]; index=-1; options.replaceChildren(); input.setAttribute('aria-expanded','false'); input.removeAttribute('aria-activedescendant'); if(reset) token=null;}
    function status(message) {options.replaceChildren();const el=document.createElement('div');el.className='mtg-places-status';el.textContent=message;options.append(el);attribution.hidden=true;popup.hidden=false;input.setAttribute('aria-expanded','true');}
    function highlight(i){index=i;Array.from(options.children).forEach((el,j)=>{el.setAttribute('aria-selected',String(i===j));if(i===j) input.setAttribute('aria-activedescendant',el.id)});if(i<0)input.removeAttribute('aria-activedescendant');}
    async function choose(prediction) {
      if(selecting || !input.isConnected) return;
      selecting=true; const original=input.value; close(true); const revision=seq;
      const selectedLabel=prediction.text.toString();
      let address;
      try {const place=prediction.toPlace();await place.fetchFields({fields:['formattedAddress']});address=place.formattedAddress || selectedLabel;}
      catch (error) {fail('details-error',error);if(input.isConnected && seq===revision){status('Impossibile completare l’indirizzo. Puoi inserirlo a mano.');}selecting=false;return;}
      selecting=false;
      if(!input.isConnected || seq!==revision || input.value!==original) return;
      input.value=address; close(true);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      if(input.id==='n42Address') input.form?.requestSubmit();
    }
    async function suggest(query, revision){
      try {
        const {AutocompleteSuggestion,AutocompleteSessionToken}=await loadPlaces();
        if(!input.isConnected || revision!==seq || document.activeElement!==input) return;
        token ||= new AutocompleteSessionToken();
        const request={input:query,sessionToken:token,language:'it',region:'it',includedRegionCodes:['it']};
        // Property intake is address-oriented; neighbourhood search also accepts districts and cities.
        if(input.id!=='n42Address') request.includedPrimaryTypes=['street_address','route','premise','subpremise'];
        diagnostic.state='requesting';
        const result=await AutocompleteSuggestion.fetchAutocompleteSuggestions(request);
        diagnostic.state='suggestions-received'; diagnostic.lastError=null; diagnostic.suggestionCount=(result.suggestions||[]).length;
        if(!input.isConnected || revision!==seq || document.activeElement!==input) return;
        items=(result.suggestions||[]).map(x=>x.placePrediction).filter(Boolean).slice(0,5);
        options.replaceChildren();index=-1;input.removeAttribute('aria-activedescendant');
        if(!items.length){status('Nessun suggerimento. Puoi proseguire con l’indirizzo digitato.');return;}
        items.forEach((prediction,i)=>{const el=document.createElement('div');el.id=options.id+'-'+i;el.className='mtg-places-option';el.setAttribute('role','option');el.setAttribute('aria-selected','false');el.textContent=prediction.text.toString();el.addEventListener('pointerdown',e=>e.preventDefault());el.addEventListener('click',()=>choose(prediction));options.append(el)});
        attribution.hidden=false;popup.hidden=false;input.setAttribute('aria-expanded','true');
      } catch (error) { fail('autocomplete-error',error); if(input.isConnected && revision===seq && document.activeElement===input) status('Suggerimenti non disponibili. Puoi continuare a digitare.'); }
    }
    input.addEventListener('input',()=>{selecting=false;close();const query=input.value.trim();if(query.length<3){token=null;return;}const revision=seq;timer=setTimeout(()=>suggest(query,revision),350);});
    input.addEventListener('keydown',e=>{if(e.key==='Escape'){close(true);return;}if(selecting&&e.key==='Enter'){e.preventDefault();return;}if(popup.hidden||!items.length)return;if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();highlight(e.key==='ArrowDown'?(index+1)%items.length:(index<=0?items.length-1:index-1));}else if(e.key==='Enter'&&index>=0){e.preventDefault();choose(items[index]);}});
    input.addEventListener('focus',()=>clearTimeout(blurTimer));
    input.addEventListener('blur',()=>{clearTimeout(timer);blurTimer=setTimeout(()=>{if(!selecting)close(true)},150)});
  }
  function scan(){document.querySelectorAll(selector).forEach(enhance)}
  const observer=new MutationObserver(scan);observer.observe(document.body,{childList:true,subtree:true});scan();
})();
