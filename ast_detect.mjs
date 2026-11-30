
import fs from 'node:fs';

function parseJS(src) {
  const n = src.length;
  let pos = 0;
  const T_EOF = 0, T_IDENT = 1, T_NUM = 2, T_STR = 3, T_TPL_FULL = 4,
        T_TPL_HEAD = 5, T_TPL_MID = 6, T_TPL_TAIL = 7, T_REGEX = 8, T_PUNC = 9, T_PRIV = 10;
  let tokType = T_EOF, tokVal = '', tokStart = 0, tokEnd = 0, tokLineBreakBefore = false;
  let prevCanBeRegex = true;

  const isIdStart = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c >= 128;
  const isIdPart = (c) => isIdStart(c) || (c >= 48 && c <= 57);
  const REGEX_KW = new Set(['return','throw','case','delete','void','typeof','instanceof','in','of','new','await','yield','else','do']);
  const REGEX_PUNC = new Set(['(','[','{',',',';',':','=','?','!','&','|','^','~','+','-','*','/','%','<','>','=>','&&','||','??','+=','-=','*=','/=','%=','&=','|=','^=','<<=','>>=','>>>=','**=','&&=','||=','??=','==','!=','===','!==','<=','>=','<<','>>','>>>','**','...']);

  function skipWS() {
    tokLineBreakBefore = false;
    while (pos < n) {
      const c = src.charCodeAt(pos);
      if (c === 32 || c === 9 || c === 11 || c === 12 || c === 160) { pos++; continue; }
      if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) { tokLineBreakBefore = true; pos++; continue; }
      if (c === 47) {
        const c2 = src.charCodeAt(pos + 1);
        if (c2 === 47) {
          pos += 2;
          while (pos < n && src.charCodeAt(pos) !== 10 && src.charCodeAt(pos) !== 13 && src.charCodeAt(pos) !== 0x2028 && src.charCodeAt(pos) !== 0x2029) pos++;
          continue;
        }
        if (c2 === 42) {
          pos += 2;
          while (pos < n) {
            const cc = src.charCodeAt(pos);
            if (cc === 10 || cc === 13) tokLineBreakBefore = true;
            if (cc === 42 && src.charCodeAt(pos + 1) === 47) { pos += 2; break; }
            pos++;
          }
          continue;
        }
      }
      if (c === 35 && pos === 0 && src.charCodeAt(1) === 33) { while (pos < n && src.charCodeAt(pos) !== 10) pos++; continue; }
      break;
    }
  }

  function readString(q) {
    const start = pos++;
    while (pos < n) {
      const c = src.charCodeAt(pos);
      if (c === 92) { pos += 2; continue; }
      if (c === q) { pos++; break; }
      pos++;
    }
    tokType = T_STR; tokVal = src.slice(start + 1, pos - 1); tokStart = start; tokEnd = pos;
  }

  function readTemplatePart(isHead) {
    const start = pos++;
    const valStart = pos;
    while (pos < n) {
      const c = src.charCodeAt(pos);
      if (c === 92) { pos += 2; continue; }
      if (c === 96) {
        tokType = isHead ? T_TPL_FULL : T_TPL_TAIL;
        tokVal = src.slice(valStart, pos);
        pos++; tokStart = start; tokEnd = pos; return;
      }
      if (c === 36 && src.charCodeAt(pos + 1) === 123) {
        tokType = isHead ? T_TPL_HEAD : T_TPL_MID;
        tokVal = src.slice(valStart, pos);
        pos += 2; tokStart = start; tokEnd = pos; return;
      }
      pos++;
    }
    tokType = isHead ? T_TPL_FULL : T_TPL_TAIL; tokVal = src.slice(valStart, pos); tokStart = start; tokEnd = pos;
  }

  function readRegex() {
    const start = pos++;
    let inClass = false;
    while (pos < n) {
      const c = src.charCodeAt(pos);
      if (c === 92) { pos += 2; continue; }
      if (inClass) { if (c === 93) inClass = false; pos++; continue; }
      if (c === 91) inClass = true;
      else if (c === 47) { pos++; break; }
      else if (c === 10 || c === 13) break;
      pos++;
    }
    while (pos < n && isIdPart(src.charCodeAt(pos))) pos++;
    tokType = T_REGEX; tokVal = src.slice(start, pos); tokStart = start; tokEnd = pos;
  }

  function nextTok(allowRegex = prevCanBeRegex) {
    skipWS();
    tokStart = pos;
    if (pos >= n) { tokType = T_EOF; tokVal = ''; tokEnd = pos; return; }
    const c = src.charCodeAt(pos);
    if (c === 34 || c === 39) { readString(c); prevCanBeRegex = false; return; }
    if (c === 96) { readTemplatePart(true); prevCanBeRegex = false; return; }
    if (c === 35 && isIdStart(src.charCodeAt(pos + 1))) {
      pos++; const s = pos; while (pos < n && isIdPart(src.charCodeAt(pos))) pos++;
      tokType = T_PRIV; tokVal = '#' + src.slice(s, pos); tokEnd = pos; prevCanBeRegex = false; return;
    }
    if (isIdStart(c)) {
      const s = pos++;
      while (pos < n && (isIdPart(src.charCodeAt(pos)) || src.charCodeAt(pos) === 92)) {
        if (src.charCodeAt(pos) === 92) { pos += 2; continue; }
        pos++;
      }
      tokType = T_IDENT; tokVal = src.slice(s, pos); tokEnd = pos; prevCanBeRegex = REGEX_KW.has(tokVal); return;
    }
    if ((c >= 48 && c <= 57) || (c === 46 && src.charCodeAt(pos + 1) >= 48 && src.charCodeAt(pos + 1) <= 57)) {
      const s = pos;
      if (c === 48 && (src.charCodeAt(pos + 1) === 120 || src.charCodeAt(pos + 1) === 88 ||
          src.charCodeAt(pos + 1) === 98 || src.charCodeAt(pos + 1) === 66 ||
          src.charCodeAt(pos + 1) === 111 || src.charCodeAt(pos + 1) === 79)) {
        pos += 2; while (pos < n && isIdPart(src.charCodeAt(pos))) pos++;
      } else {
        while (pos < n && ((src.charCodeAt(pos) >= 48 && src.charCodeAt(pos) <= 57) || src.charCodeAt(pos) === 95)) pos++;
        if (src.charCodeAt(pos) === 46 && src.charCodeAt(pos + 1) !== 46) {
          pos++; while (pos < n && ((src.charCodeAt(pos) >= 48 && src.charCodeAt(pos) <= 57) || src.charCodeAt(pos) === 95)) pos++;
        }
        if (src.charCodeAt(pos) === 101 || src.charCodeAt(pos) === 69) {
          pos++; if (src.charCodeAt(pos) === 43 || src.charCodeAt(pos) === 45) pos++;
          while (pos < n && ((src.charCodeAt(pos) >= 48 && src.charCodeAt(pos) <= 57) || src.charCodeAt(pos) === 95)) pos++;
        }
        if (src.charCodeAt(pos) === 110) pos++;
      }
      tokType = T_NUM; tokVal = src.slice(s, pos); tokEnd = pos; prevCanBeRegex = false; return;
    }
    if (c === 47 && allowRegex) { readRegex(); prevCanBeRegex = false; return; }
    const s4 = src.slice(pos, pos + 4);
    if (s4 === '>>>=') { pos += 4; tokType = T_PUNC; tokVal = s4; tokEnd = pos; prevCanBeRegex = true; return; }
    const s3 = src.slice(pos, pos + 3);
    if (s3 === '===' || s3 === '!==' || s3 === '>>>' || s3 === '<<=' || s3 === '>>=' ||
        s3 === '**=' || s3 === '&&=' || s3 === '||=' || s3 === '??=' || s3 === '...') {
      pos += 3; tokType = T_PUNC; tokVal = s3; tokEnd = pos; prevCanBeRegex = REGEX_PUNC.has(s3); return;
    }
    const s2 = src.slice(pos, pos + 2);
    if ((s2 === '=>' || s2 === '==' || s2 === '!=' || s2 === '<=' || s2 === '>=' ||
        s2 === '<<' || s2 === '>>' || s2 === '++' || s2 === '--' || s2 === '**' ||
        s2 === '&&' || s2 === '||' || s2 === '??' || s2 === '?.' ||
        s2 === '+=' || s2 === '-=' || s2 === '*=' || s2 === '/=' || s2 === '%=' ||
        s2 === '&=' || s2 === '|=' || s2 === '^=') &&
        !(s2 === '?.' && src.charCodeAt(pos + 2) >= 48 && src.charCodeAt(pos + 2) <= 57)) {
      pos += 2; tokType = T_PUNC; tokVal = s2; tokEnd = pos; prevCanBeRegex = REGEX_PUNC.has(s2); return;
    }
    pos++; tokType = T_PUNC; tokVal = src[pos - 1]; tokEnd = pos; prevCanBeRegex = REGEX_PUNC.has(tokVal);
  }

  nextTok(true);
  const is = (v) => tokType === T_PUNC && tokVal === v;
  const isKw = (v) => tokType === T_IDENT && tokVal === v;
  const eat = (v) => { if (is(v)) { nextTok(); return true; } return false; };
  const eatKw = (v) => { if (isKw(v)) { nextTok(); return true; } return false; };
  const expect = (v) => { if (is(v) || isKw(v)) nextTok(); else throw new SyntaxError(`Expected '${v}', got '${tokVal}' at ${tokStart}`); };
  const semicolon = () => { if (is(';')) nextTok(); };

  function lookAheadWordAfterAsync() {
    let i = pos;
    while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++;
    return src.slice(i, i + 8) === 'function' && !isIdPart(src.charCodeAt(i + 8)) ? 'function' : '';
  }

  function parseProgram() {
    const body = [];
    while (tokType !== T_EOF) body.push(parseStatement());
    return { type: 'Program', body };
  }
  function parseBlock() {
    expect('{'); const body = [];
    while (!is('}') && tokType !== T_EOF) body.push(parseStatement());
    expect('}'); return { type: 'BlockStatement', body };
  }
  function parseStatement() {
    if (is(';')) { nextTok(); return { type: 'EmptyStatement' }; }
    if (is('{')) return parseBlock();
    if (tokType === T_IDENT) {
      switch (tokVal) {
        case 'var': case 'let': case 'const': return parseVarDecl(false);
        case 'function': return parseFunction(true);
        case 'async': if (lookAheadWordAfterAsync() === 'function') { nextTok(); return parseFunction(true, true); } break;
        case 'class': return parseClass(true);
        case 'if': return parseIf();
        case 'for': return parseFor();
        case 'while': return parseWhile();
        case 'do': return parseDoWhile();
        case 'switch': return parseSwitch();
        case 'return': {
          nextTok();
          const arg = (!is(';') && !is('}') && !tokLineBreakBefore && tokType !== T_EOF) ? parseExpression() : null;
          semicolon(); return { type: 'ReturnStatement', argument: arg };
        }
        case 'throw': { nextTok(); const arg = parseExpression(); semicolon(); return { type: 'ThrowStatement', argument: arg }; }
        case 'try': return parseTry();
        case 'break': case 'continue': {
          const t = tokVal === 'break' ? 'BreakStatement' : 'ContinueStatement';
          nextTok(); if (tokType === T_IDENT && !tokLineBreakBefore) nextTok(); semicolon(); return { type: t };
        }
        case 'with': { nextTok(); expect('('); parseExpression(); expect(')'); return parseStatement(); }
        case 'debugger': { nextTok(); semicolon(); return { type: 'DebuggerStatement' }; }
        case 'import': return parseImportOrExpr();
        case 'export': return parseExport();
      }
    }
    const expr = parseExpression();
    if (expr.type === 'Identifier' && is(':')) { nextTok(); return { type: 'LabeledStatement', label: expr, body: parseStatement() }; }
    semicolon(); return { type: 'ExpressionStatement', expression: expr };
  }
  function parseBlockOrSkipBraces() {
    expect('{'); let d = 1;
    while (d > 0 && tokType !== T_EOF) { if (is('{')) d++; else if (is('}')) d--; nextTok(); }
  }
  function parseImportOrExpr() {
    let i = pos;
    while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9 || src.charCodeAt(i) === 10)) i++;
    if (src[i] === '(' || src[i] === '.') { const expr = parseExpression(); semicolon(); return { type: 'ExpressionStatement', expression: expr }; }
    nextTok();
    if (tokType === T_STR) { nextTok(); semicolon(); return { type: 'ImportDeclaration' }; }
    while (!isKw('from') && !is(';') && tokType !== T_EOF) nextTok();
    if (eatKw('from') && tokType === T_STR) nextTok();
    if ((isKw('with') || isKw('assert')) && !tokLineBreakBefore) { nextTok(); if (is('{')) parseBlockOrSkipBraces(); }
    semicolon(); return { type: 'ImportDeclaration' };
  }
  function parseExport() {
    nextTok();
    if (eatKw('default')) {
      if (isKw('function') || (isKw('async') && lookAheadWordAfterAsync() === 'function')) {
        const isA = eatKw('async'); return { type: 'ExportDefaultDeclaration', declaration: parseFunction(true, isA) };
      }
      if (isKw('class')) return { type: 'ExportDefaultDeclaration', declaration: parseClass(true) };
      const expr = parseExpression(); semicolon(); return { type: 'ExportDefaultDeclaration', declaration: expr };
    }
    if (eat('*')) { if (eatKw('as')) nextTok(); if (eatKw('from') && tokType === T_STR) nextTok(); semicolon(); return { type: 'ExportAllDeclaration' }; }
    if (is('{')) { parseBlockOrSkipBraces(); if (eatKw('from') && tokType === T_STR) nextTok(); semicolon(); return { type: 'ExportNamedDeclaration', declaration: null }; }
    return { type: 'ExportNamedDeclaration', declaration: parseStatement() };
  }
  function parseVarDecl(inFor) {
    const kind = tokVal; nextTok(); const declarations = [];
    while (true) {
      const id = parseBindingPattern();
      let init = null; if (eat('=')) init = parseAssign(inFor);
      declarations.push({ type: 'VariableDeclarator', id, init });
      if (!eat(',')) break;
    }
    if (!inFor) semicolon(); return { type: 'VariableDeclaration', kind, declarations };
  }
  function parseBindingPattern() {
    if (is('{')) {
      nextTok(); const properties = [];
      while (!is('}') && tokType !== T_EOF) {
        if (eat('...')) { properties.push({ type: 'RestElement', argument: parseBindingPattern() }); eat(','); continue; }
        let key;
        if (eat('[')) { key = parseAssign(); expect(']'); } else { key = { type: 'Identifier', name: tokVal }; nextTok(); }
        let value = key;
        if (eat(':')) value = parseBindingPattern();
        if (eat('=')) value = { type: 'AssignmentPattern', left: value, right: parseAssign() };
        properties.push({ type: 'Property', key, value });
        if (!eat(',')) break;
      }
      expect('}'); return { type: 'ObjectPattern', properties };
    }
    if (is('[')) {
      nextTok(); const elements = [];
      while (!is(']') && tokType !== T_EOF) {
        if (is(',')) { elements.push(null); nextTok(); continue; }
        if (eat('...')) { elements.push({ type: 'RestElement', argument: parseBindingPattern() }); eat(','); continue; }
        let el = parseBindingPattern();
        if (eat('=')) el = { type: 'AssignmentPattern', left: el, right: parseAssign() };
        elements.push(el);
        if (!eat(',')) break;
      }
      expect(']'); return { type: 'ArrayPattern', elements };
    }
    if (tokType !== T_IDENT) throw new SyntaxError('Expected ident in binding pattern');
    const name = tokVal; nextTok(); return { type: 'Identifier', name };
  }
  function parseParamList() {
    expect('('); const params = [];
    while (!is(')') && tokType !== T_EOF) {
      if (eat('...')) params.push({ type: 'RestElement', argument: parseBindingPattern() });
      else { let p = parseBindingPattern(); if (eat('=')) p = { type: 'AssignmentPattern', left: p, right: parseAssign() }; params.push(p); }
      if (!eat(',')) break;
    }
    expect(')'); return params;
  }
  function parseFunction(isDecl, isAsync = false) {
    if (!isAsync) isAsync = eatKw('async');
    expect('function'); const generator = eat('*');
    let id = null; if (tokType === T_IDENT && !is('(')) { id = { type: 'Identifier', name: tokVal }; nextTok(); }
    const params = parseParamList(); const body = parseBlock();
    return { type: isDecl ? 'FunctionDeclaration' : 'FunctionExpression', id, params, body, async: isAsync, generator };
  }
  function parseClass(isDecl) {
    expect('class');
    let id = null; if (tokType === T_IDENT && !isKw('extends') && !is('{')) { id = { type: 'Identifier', name: tokVal }; nextTok(); }
    let superClass = null; if (eatKw('extends')) superClass = parseLHS();
    expect('{'); const body = [];
    while (!is('}') && tokType !== T_EOF) {
      if (is(';')) { nextTok(); continue; }
      let isStatic = false;
      if (isKw('static')) {
        let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9 || src.charCodeAt(i) === 10)) i++;
        if (src[i] === '{') { nextTok(); body.push({ type: 'StaticBlock', body: parseBlock().body }); continue; }
        if (src[i] !== '=' && src[i] !== '(' && src[i] !== ';' && src[i] !== '}') { isStatic = true; nextTok(); }
      }
      let kind = 'method', isAsync = false, isGen = false;
      if (isKw('async')) {
        let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++;
        if (src[i] !== '(' && src[i] !== '=' && src[i] !== ';' && src[i] !== '}') { isAsync = true; nextTok(); }
      }
      if (!isAsync && (isKw('get') || isKw('set'))) {
        let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++;
        if (src[i] !== '(' && src[i] !== '=' && src[i] !== ';' && src[i] !== '}') { kind = tokVal; nextTok(); }
      }
      if (eat('*')) isGen = true;
      let computed = false, key = null;
      if (eat('[')) { computed = true; key = parseAssign(); expect(']'); }
      else if (tokType === T_PRIV) { key = { type: 'PrivateIdentifier', name: tokVal }; nextTok(); }
      else if (tokType === T_STR || tokType === T_NUM) { key = { type: 'Literal', value: tokVal }; nextTok(); }
      else { key = { type: 'Identifier', name: tokVal }; nextTok(); }
      if (is('(')) {
        const params = parseParamList(); const fnBody = parseBlock();
        if (key.type === 'Identifier' && key.name === 'constructor' && !isStatic) kind = 'constructor';
        body.push({ type: 'MethodDefinition', key, computed, kind, static: isStatic, value: { type: 'FunctionExpression', params, body: fnBody, async: isAsync, generator: isGen } });
      } else {
        let value = null; if (eat('=')) value = parseAssign(); semicolon();
        body.push({ type: 'PropertyDefinition', key, computed, static: isStatic, value });
      }
    }
    expect('}'); return { type: isDecl ? 'ClassDeclaration' : 'ClassExpression', id, superClass, body: { type: 'ClassBody', body } };
  }
  function parseIf() {
    nextTok(); expect('('); const test = parseExpression(); expect(')');
    const consequent = parseStatement(); const alternate = eatKw('else') ? parseStatement() : null;
    return { type: 'IfStatement', test, consequent, alternate };
  }
  function parseFor() {
    nextTok(); const isAwait = eatKw('await'); expect('('); let init = null;
    if (!is(';')) {
      if (isKw('var') || isKw('let') || isKw('const')) {
        init = parseVarDecl(true);
        if (eatKw('in') || eatKw('of')) { const right = parseExpression(); expect(')'); return { type: 'ForInOfStatement', left: init, right, body: parseStatement(), await: isAwait }; }
      } else {
        init = parseExpression(true);
        if (eatKw('in') || eatKw('of')) { const right = parseExpression(); expect(')'); return { type: 'ForInOfStatement', left: init, right, body: parseStatement(), await: isAwait }; }
      }
    }
    expect(';'); const test = is(';') ? null : parseExpression(); expect(';');
    const update = is(')') ? null : parseExpression(); expect(')');
    return { type: 'ForStatement', init, test, update, body: parseStatement() };
  }
  function parseWhile() { nextTok(); expect('('); const test = parseExpression(); expect(')'); return { type: 'WhileStatement', test, body: parseStatement() }; }
  function parseDoWhile() { nextTok(); const body = parseStatement(); expect('while'); expect('('); const test = parseExpression(); expect(')'); semicolon(); return { type: 'DoWhileStatement', body, test }; }
  function parseSwitch() {
    nextTok(); expect('('); const discriminant = parseExpression(); expect(')'); expect('{'); const cases = [];
    while (!is('}') && tokType !== T_EOF) {
      let test = null; if (eatKw('case')) test = parseExpression(); else expect('default'); expect(':');
      const consequent = [];
      while (!is('}') && !isKw('case') && !isKw('default') && tokType !== T_EOF) consequent.push(parseStatement());
      cases.push({ type: 'SwitchCase', test, consequent });
    }
    expect('}'); return { type: 'SwitchStatement', discriminant, cases };
  }
  function parseTry() {
    nextTok(); const block = parseBlock(); let handler = null;
    if (eatKw('catch')) { let param = null; if (eat('(')) { param = parseBindingPattern(); expect(')'); } handler = { type: 'CatchClause', param, body: parseBlock() }; }
    const finalizer = eatKw('finally') ? parseBlock() : null;
    return { type: 'TryStatement', block, handler, finalizer };
  }
  function parseExpression(noIn = false) {
    const e = parseAssign(noIn); if (!is(',')) return e;
    const expressions = [e]; while (eat(',')) expressions.push(parseAssign(noIn));
    return { type: 'SequenceExpression', expressions };
  }
  const ASSIGN_OPS = new Set(['=','+=','-=','*=','/=','%=','**=','<<=','>>=','>>>=','&=','|=','^=','&&=','||=','??=']);
  const saveState = () => ({ pos, tokType, tokVal, tokStart, tokEnd, tokLineBreakBefore, prevCanBeRegex });
  const restoreState = (s) => { pos = s.pos; tokType = s.tokType; tokVal = s.tokVal; tokStart = s.tokStart; tokEnd = s.tokEnd; tokLineBreakBefore = s.tokLineBreakBefore; prevCanBeRegex = s.prevCanBeRegex; };
  function tryParseArrowAfterParen(isAsync) {
    try { const params = parseParamList(); if (!eat('=>')) return null; return parseArrowBody(params, isAsync); } catch { return null; }
  }
  function parseArrowBody(params, isAsync) {
    const expression = !is('{'); const body = expression ? parseAssign() : parseBlock();
    return { type: 'ArrowFunctionExpression', params, body, async: isAsync, expression };
  }
  function parseAssign(noIn = false) {
    if (isKw('yield')) {
      nextTok(); const delegate = eat('*');
      const arg = (!is(';') && !is('}') && !is(')') && !is(']') && !is(',') && !is(':') && !tokLineBreakBefore) ? parseAssign(noIn) : null;
      return { type: 'YieldExpression', delegate, argument: arg };
    }
    if (tokType === T_IDENT) {
      if (tokVal === 'async') {
        let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++;
        if (src[i] === '(') {
          const saved = saveState(); nextTok(); const arrow = tryParseArrowAfterParen(true); if (arrow) return arrow; restoreState(saved);
        } else if (isIdStart(src.charCodeAt(i))) {
          const saved = saveState(); nextTok(); const param = { type: 'Identifier', name: tokVal }; nextTok();
          if (eat('=>')) return parseArrowBody([param], true); restoreState(saved);
        }
      } else {
        let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++;
        if (src[i] === '=' && src[i + 1] === '>') {
          const param = { type: 'Identifier', name: tokVal }; nextTok(); nextTok(); return parseArrowBody([param], false);
        }
      }
    }
    if (is('(')) { const saved = saveState(); const arrow = tryParseArrowAfterParen(false); if (arrow) return arrow; restoreState(saved); }
    const left = parseCond(noIn);
    if (tokType === T_PUNC && ASSIGN_OPS.has(tokVal)) { const op = tokVal; nextTok(); return { type: 'AssignmentExpression', operator: op, left, right: parseAssign(noIn) }; }
    return left;
  }
  function parseCond(noIn) {
    const test = parseBin(1, noIn);
    if (eat('?')) { const consequent = parseAssign(false); expect(':'); const alternate = parseAssign(noIn); return { type: 'ConditionalExpression', test, consequent, alternate }; }
    return test;
  }
  const PRECEDENCE = { '??':1,'||':1,'&&':2,'|':3,'^':4,'&':5,'==':6,'!=':6,'===':6,'!==':6,'<':7,'<=':7,'>':7,'>=':7,'in':7,'instanceof':7,'<<':8,'>>':8,'>>>':8,'+':9,'-':9,'*':10,'/':10,'%':10,'**':11 };
  function getBinOp(noIn) {
    if (tokType === T_PUNC && PRECEDENCE[tokVal]) return tokVal;
    if (tokType === T_IDENT && (tokVal === 'instanceof' || (!noIn && tokVal === 'in'))) return tokVal;
    return null;
  }
  function parseBin(minPrec, noIn) {
    let left = parseUnary();
    while (true) {
      const op = getBinOp(noIn); if (!op) break;
      const prec = PRECEDENCE[op]; if (prec < minPrec) break;
      nextTok(); const right = parseBin(op === '**' ? prec : prec + 1, noIn);
      left = { type: (op === '&&' || op === '||' || op === '??') ? 'LogicalExpression' : 'BinaryExpression', operator: op, left, right };
    }
    return left;
  }
  const UNARY_KW = new Set(['typeof','void','delete','await']);
  const UNARY_PUNC = new Set(['!','~','+','-']);
  function parseUnary() {
    if ((tokType === T_PUNC && UNARY_PUNC.has(tokVal)) || (tokType === T_IDENT && UNARY_KW.has(tokVal))) {
      const op = tokVal; nextTok();
      if (op === 'await') return { type: 'AwaitExpression', argument: parseUnary() };
      return { type: 'UnaryExpression', operator: op, prefix: true, argument: parseUnary() };
    }
    if (is('++') || is('--')) { const op = tokVal; nextTok(); return { type: 'UpdateExpression', operator: op, prefix: true, argument: parseUnary() }; }
    const expr = parseLHS();
    if (!tokLineBreakBefore && (is('++') || is('--'))) { const op = tokVal; nextTok(); return { type: 'UpdateExpression', operator: op, prefix: false, argument: expr }; }
    return expr;
  }
  function parseLHS(allowCall = true) {
    let expr;
    if (eatKw('new')) {
      if (eat('.')) { nextTok(); expr = { type: 'MetaProperty' }; }
      else { const callee = parseLHS(false); const args = is('(') ? parseArgs() : []; expr = { type: 'NewExpression', callee, arguments: args }; }
    } else expr = parsePrimary();
    while (true) {
      if (eat('?.')) {
        if (is('(')) { if (!allowCall) break; expr = { type: 'ChainExpression', expression: { type: 'CallExpression', callee: expr, arguments: parseArgs(), optional: true } }; }
        else if (eat('[')) { const prop = parseExpression(); expect(']'); expr = { type: 'MemberExpression', object: expr, property: prop, computed: true, optional: true }; }
        else { const prop = { type: 'Identifier', name: tokVal }; nextTok(); expr = { type: 'MemberExpression', object: expr, property: prop, computed: false, optional: true }; }
      } else if (eat('.')) {
        const prop = { type: tokType === T_PRIV ? 'PrivateIdentifier' : 'Identifier', name: tokVal }; nextTok();
        expr = { type: 'MemberExpression', object: expr, property: prop, computed: false };
      } else if (eat('[')) {
        const prop = parseExpression(); expect(']'); expr = { type: 'MemberExpression', object: expr, property: prop, computed: true };
      } else if (allowCall && is('(')) {
        expr = { type: 'CallExpression', callee: expr, arguments: parseArgs() };
      } else if (tokType === T_TPL_FULL || tokType === T_TPL_HEAD) {
        expr = { type: 'TaggedTemplateExpression', tag: expr, quasi: parseTemplateLiteral() };
      } else break;
    }
    return expr;
  }
  function parseArgs() {
    expect('('); const args = [];
    while (!is(')') && tokType !== T_EOF) {
      if (eat('...')) args.push({ type: 'SpreadElement', argument: parseAssign() }); else args.push(parseAssign());
      if (!eat(',')) break;
    }
    expect(')'); return args;
  }
  function parsePrimary() {
    if (tokType === T_IDENT) {
      if (tokVal === 'function') return parseFunction(false);
      if (tokVal === 'async' && lookAheadWordAfterAsync() === 'function') { nextTok(); return parseFunction(false, true); }
      if (tokVal === 'class') return parseClass(false);
      if (tokVal === 'this') { nextTok(); return { type: 'ThisExpression' }; }
      if (tokVal === 'super') { nextTok(); return { type: 'Super' }; }
      if (tokVal === 'true' || tokVal === 'false') { const v = tokVal === 'true'; nextTok(); return { type: 'Literal', value: v }; }
      if (tokVal === 'null') { nextTok(); return { type: 'Literal', value: null }; }
      const name = tokVal; nextTok(); return { type: 'Identifier', name };
    }
    if (tokType === T_NUM) { const raw = tokVal; nextTok(); return { type: 'Literal', value: Number(raw.replace(/_/g, '')), raw }; }
    if (tokType === T_STR) { const v = tokVal; nextTok(); return { type: 'Literal', value: v }; }
    if (tokType === T_REGEX) { const v = tokVal; nextTok(); return { type: 'Literal', regex: v }; }
    if (tokType === T_TPL_FULL || tokType === T_TPL_HEAD) return parseTemplateLiteral();
    if (is('(')) { nextTok(); const expr = parseExpression(); expect(')'); return expr; }
    if (is('[')) return parseArrayLiteral();
    if (is('{')) return parseObjectLiteral();
    if (tokType === T_PRIV) { const name = tokVal; nextTok(); return { type: 'PrivateIdentifier', name }; }
    throw new SyntaxError(`Unexpected token '${tokVal}' at ${tokStart}`);
  }
  function parseTemplateLiteral() {
    const quasis = [], expressions = [];
    if (tokType === T_TPL_FULL) { quasis.push({ type: 'TemplateElement', value: { raw: tokVal }, tail: true }); nextTok(); return { type: 'TemplateLiteral', quasis, expressions }; }
    quasis.push({ type: 'TemplateElement', value: { raw: tokVal }, tail: false }); nextTok(true);
    while (true) {
      expressions.push(parseExpression());
      if (!is('}')) throw new SyntaxError(`Expected '}' in template expr at ${tokStart}`);
      pos = tokStart; readTemplatePart(false);
      if (tokType === T_TPL_TAIL) { quasis.push({ type: 'TemplateElement', value: { raw: tokVal }, tail: true }); nextTok(); break; }
      quasis.push({ type: 'TemplateElement', value: { raw: tokVal }, tail: false }); nextTok(true);
    }
    return { type: 'TemplateLiteral', quasis, expressions };
  }
  function parseArrayLiteral() {
    expect('['); const elements = [];
    while (!is(']') && tokType !== T_EOF) {
      if (is(',')) { elements.push(null); nextTok(); continue; }
      if (eat('...')) elements.push({ type: 'SpreadElement', argument: parseAssign() }); else elements.push(parseAssign());
      if (!eat(',')) break;
    }
    expect(']'); return { type: 'ArrayExpression', elements };
  }
  function parseObjectLiteral() {
    expect('{'); const properties = [];
    while (!is('}') && tokType !== T_EOF) {
      if (eat('...')) { properties.push({ type: 'SpreadElement', argument: parseAssign() }); if (!eat(',')) break; continue; }
      let kind = 'init', isAsync = false, isGen = false, computed = false, method = false, shorthand = false;
      if (isKw('async')) { let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++; if (src[i] !== ':' && src[i] !== ',' && src[i] !== '}' && src[i] !== '(') { isAsync = true; nextTok(); } }
      if (!isAsync && (isKw('get') || isKw('set'))) { let i = pos; while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++; if (src[i] !== ':' && src[i] !== ',' && src[i] !== '}' && src[i] !== '(') { kind = tokVal; nextTok(); } }
      if (eat('*')) isGen = true;
      let key;
      if (eat('[')) { computed = true; key = parseAssign(); expect(']'); }
      else if (tokType === T_STR || tokType === T_NUM) { key = { type: 'Literal', value: tokVal }; nextTok(); }
      else { key = { type: 'Identifier', name: tokVal }; nextTok(); }
      let value;
      if (is('(')) { method = true; value = { type: 'FunctionExpression', params: parseParamList(), body: parseBlock(), async: isAsync, generator: isGen }; }
      else if (eat(':')) value = parseAssign();
      else { shorthand = true; value = eat('=') ? { type: 'AssignmentPattern', left: key, right: parseAssign() } : key; }
      properties.push({ type: 'Property', key, value, kind, computed, method, shorthand });
      if (!eat(',')) break;
    }
    expect('}'); return { type: 'ObjectExpression', properties };
  }
  return parseProgram();
}

function walk(node, fn, parent = null) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) walk(node[i], fn, parent); return; }
  if (typeof node.type === 'string' && fn(node, parent) === false) return;
  for (const k of Object.keys(node)) {
    if (k === 'type') continue;
    const v = node[k];
    if (v && typeof v === 'object') walk(v, fn, node);
  }
}

function exprList(node) {
  if (!node) return [];
  if (node.type === 'SequenceExpression') { const out = []; for (const e of node.expressions) out.push(...exprList(e)); return out; }
  return [node];
}

function flattenStmts(bodyNode) {
  const out = [];
  const list = Array.isArray(bodyNode) ? bodyNode : (bodyNode?.body || []);
  for (const st of list) {
    if (!st) continue;
    if (st.type === 'ExpressionStatement') {
      for (const e of exprList(st.expression)) out.push({ type: 'ExpressionStatement', expression: e });
    } else if (st.type === 'ReturnStatement' && st.argument?.type === 'SequenceExpression') {
      const seq = st.argument.expressions;
      for (let i = 0; i < seq.length - 1; i++) out.push({ type: 'ExpressionStatement', expression: seq[i] });
      out.push({ type: 'ReturnStatement', argument: seq[seq.length - 1] });
    } else if (st.type === 'BlockStatement') out.push(...flattenStmts(st.body));
    else out.push(st);
  }
  return out;
}

const memberProp = (node) => (node && node.type === 'MemberExpression' && !node.computed) ? (node.property?.name || null) : null;
function isThisMember(node, prop) {
  if (!node || node.type !== 'MemberExpression' || node.computed || node.object?.type !== 'ThisExpression') return null;
  const name = node.property?.name || null;
  return (prop && name !== prop) ? null : name;
}
function isBoolLit(node, expected) {
  if (!node) return false;
  if (node.type === 'Literal' && typeof node.value === 'boolean') return node.value === expected;
  if (node.type === 'UnaryExpression' && node.operator === '!' && node.argument?.type === 'Literal') return (node.argument.value === 0) === expected;
  return false;
}
function isInfinityExpr(node, negative = false) {
  if (!node) return false;
  if (!negative) {
    if (node.type === 'Identifier' && node.name === 'Infinity') return true;
    if (node.type === 'BinaryExpression' && node.operator === '/' && node.left?.value === 1 && node.right?.value === 0) return true;
    if (node.type === 'MemberExpression' && node.object?.name === 'Number' && node.property?.name === 'POSITIVE_INFINITY') return true;
    return false;
  }
  if (node.type === 'UnaryExpression' && node.operator === '-') return isInfinityExpr(node.argument, false);
  if (node.type === 'MemberExpression' && node.object?.name === 'Number' && node.property?.name === 'NEGATIVE_INFINITY') return true;
  return false;
}
function getKeyName(prop) {
  if (!prop || prop.computed) return null;
  if (prop.key?.type === 'Identifier' || prop.key?.type === 'PrivateIdentifier') return prop.key.name;
  if (prop.key?.type === 'Literal') return String(prop.key.value);
  return null;
}
function strVal(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis.length === 1) return node.quasis[0].value.raw;
  return null;
}

function detectSymbolsAST(programs) {
  const INVALID = new Set(['this', 'window', 'self', 'globalThis', 'document', 'Math', 'PIXI']);
  const classes = [];
  for (const ast of programs) {
    walk(ast, (node, parent) => {
      let clsNode = null, clsName = null;
      if (node.type === 'ClassDeclaration') { clsNode = node; clsName = node.id?.name || null; }
      else if (node.type === 'ClassExpression') {
        clsNode = node;
        if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') clsName = parent.id.name;
        else if (parent?.type === 'AssignmentExpression' && parent.left?.type === 'Identifier') clsName = parent.left.name;
        if (!clsName) clsName = node.id?.name || null;
      }
      if (clsNode) {
        const members = clsNode.body?.body || [];
        classes.push({
          name: clsName,
          superName: clsNode.superClass?.type === 'Identifier' ? clsNode.superClass.name : null,
          node: clsNode,
          ctor: members.find((m) => m.type === 'MethodDefinition' && m.kind === 'constructor') || null,
          methods: members.filter((m) => m.type === 'MethodDefinition'),
          props: members.filter((m) => m.type === 'PropertyDefinition'),
        });
      }
    });
  }
  const walkAll = (fn) => { for (const ast of programs) walk(ast, fn); };

  let dpCls = null, gpClasses = null;
  const neededKeys = ['global', 'animals', 'foods', 'abilities'];
  for (const cls of classes) {
    if (!cls.ctor) continue;
    let foundClsProp = null;
    walk(cls.ctor.value.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left) && n.right?.type === 'ObjectExpression') {
        const keys = new Set(n.right.properties.map((p) => getKeyName(p)).filter(Boolean));
        if (neededKeys.every((k) => keys.has(k))) foundClsProp = memberProp(n.left);
      }
    });
    if (foundClsProp) { dpCls = cls; gpClasses = foundClsProp; break; }
  }
  if (!gpClasses) {
    walkAll((n) => {
      if (gpClasses) return false;
      if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left) && n.right?.type === 'ObjectExpression') {
        const keys = new Set(n.right.properties.map((p) => getKeyName(p)).filter(Boolean));
        if (neededKeys.every((k) => keys.has(k))) gpClasses = memberProp(n.left);
      }
    });
  }

    let gpSettings = null, gpNetwork = null, gpLoop = null, gpCamera = null, gpMap = null, gpConfig = null, mlInput = null, gpMinimap = null, minimapClsName = null, gpResProp = null;
  if (dpCls?.ctor) {
    const ctorAssigns = [];
    walk(dpCls.ctor.value.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left)) {
        const prop = memberProp(n.left);
        ctorAssigns.push({ prop, right: n.right });
        if (!gpResProp && n.right?.type === 'ObjectExpression') {
          const objKeys = new Set(n.right.properties.map((p) => getKeyName(p)).filter(Boolean));
          const resPropNode = n.right.properties.find((p) => getKeyName(p) === 'resource');
          if (objKeys.has('xp') && objKeys.has('oxygen') && objKeys.has('rank') && resPropNode?.value?.type === 'ObjectExpression') {
            const resKeys = new Set(resPropNode.value.properties.map((p) => getKeyName(p)).filter(Boolean));
            if (resKeys.has('value')) gpResProp = prop;
          }
        }
        if (n.right?.type === 'NewExpression') {
          const args = n.right.arguments || [];
          if (args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'protocol' &&
              args[0].object?.type === 'MemberExpression' && memberProp(args[0].object) === 'networking' &&
              isThisMember(args[0].object.object)) {
            gpNetwork = prop; gpSettings = memberProp(args[0].object.object);
          }
          if (args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'volume' &&
              args[0].object?.type === 'MemberExpression' && memberProp(args[0].object) === 'audio' &&
              isThisMember(args[0].object.object)) {
            if (!gpSettings) gpSettings = memberProp(args[0].object.object);
          }
          if (args.length >= 2 &&
              args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'canvas' && isThisMember(args[0].object) &&
              args[1]?.type === 'MemberExpression' && memberProp(args[1]) === 'interpolation' && isThisMember(args[1].object)) {
            gpCamera = prop; gpLoop = memberProp(args[0].object);
          }
          if (args.length >= 2 &&
              args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'world' && isThisMember(args[0].object) &&
              isThisMember(args[1], 'colors')) {
            gpMap = prop; if (!gpLoop) gpLoop = memberProp(args[0].object);
          }
          if (args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'HUD' && isThisMember(args[0].object)) {
            if (!gpLoop) gpLoop = memberProp(args[0].object);
            gpMinimap = prop;
            if (n.right.callee?.type === 'Identifier') minimapClsName = n.right.callee.name;
          }
          if (args.length >= 1 && args[0]?.type === 'MemberExpression' && memberProp(args[0]) === 'isMobile' && isThisMember(args[0].object, 'SDK')) {
            mlInput = prop;
          }
        }
      }
    });
    for (let i = 0; i + 2 < ctorAssigns.length; i++) {
      if (ctorAssigns[i].prop === 'colors' && ctorAssigns[i + 2].prop === 'SDK') { gpConfig = ctorAssigns[i + 1].prop; break; }
    }
  }
  let loopRafCb = null;
  for (const cls of classes) {
    if (loopRafCb) break;
    const hasRender = cls.methods.some((m) => m.key?.name === 'render');
    const hasPaused = cls.props.some((p) => getKeyName(p) === 'paused');
    if (!hasRender && !hasPaused) continue;
    walk(cls.node.body, (x) => {
      if (loopRafCb) return false;
      if (x.type === 'AssignmentExpression' && x.operator === '=' && isThisMember(x.left, 'loop') &&
          x.right?.type === 'CallExpression' && x.right.callee?.name === 'requestAnimationFrame' &&
          isThisMember(x.right.arguments?.[0])) {
        loopRafCb = memberProp(x.right.arguments[0]);
        return false;
      }
    });
    if (!loopRafCb) {
      walk(cls.node.body, (x) => {
        if (loopRafCb) return false;
        if (x.type === 'CallExpression' && x.callee?.name === 'requestAnimationFrame' &&
            isThisMember(x.arguments?.[0])) {
          loopRafCb = memberProp(x.arguments[0]);
          return false;
        }
      });
    }
  }
  if (!gpResProp) {
    walkAll((n) => {
      if (gpResProp) return false;
      if (n.type === 'CallExpression' && memberProp(n.callee) === 'on' && n.arguments?.length >= 2 && n.arguments[0]?.type === 'Literal' && n.arguments[0].value === 20) {
        walk(n.arguments[1].body || n.arguments[1], (x) => {
          if (x.type === 'AssignmentExpression' && x.operator === '=' &&
              x.left?.type === 'MemberExpression' && memberProp(x.left) === 'value' &&
              x.left.object?.type === 'MemberExpression' && memberProp(x.left.object) === 'resource' &&
              x.left.object.object?.type === 'MemberExpression' && !x.left.object.object.computed &&
              x.left.object.object.object?.type === 'Identifier') {
            gpResProp = memberProp(x.left.object.object);
            return false;
          }
        });
      }
    });
  }

  let gameObj = null;
  walkAll((n) => {
    if (gameObj) return false;
    if (n.type === 'AssignmentExpression' && n.operator === '=' &&
        n.left?.type === 'MemberExpression' && !n.left.computed &&
        n.left.object?.type === 'Identifier' && n.left.object.name === 'window' &&
        n.right?.type === 'Identifier' && n.left.property?.name === n.right.name && !INVALID.has(n.right.name)) {
      gameObj = n.right.name; return false;
    }
  });
  if (!gameObj) {
    walkAll((n) => {
      if (gameObj) return false;
      if (n.type === 'SequenceExpression' || n.type === 'BlockStatement' || n.type === 'Program') {
        const items = n.type === 'SequenceExpression' ? n.expressions : n.body;
        for (let i = 0; i + 1 < items.length; i++) {
          const cur = items[i]?.type === 'ExpressionStatement' ? items[i].expression : items[i];
          const nxt = items[i + 1]?.type === 'ExpressionStatement' ? items[i + 1].expression : items[i + 1];
          if (cur?.type === 'CallExpression' && memberProp(cur.callee) === 'setCustomLoop' && isBoolLit(cur.arguments?.[0], true)) {
            if (nxt?.type === 'AssignmentExpression' && nxt.left?.type === 'Identifier' && nxt.right?.type === 'NewExpression' && !INVALID.has(nxt.left.name)) gameObj = nxt.left.name;
            else if (nxt?.type === 'VariableDeclaration') {
              const d = nxt.declarations?.[0];
              if (d?.id?.type === 'Identifier' && d.init?.type === 'NewExpression' && !INVALID.has(d.id.name)) gameObj = d.id.name;
            }
          }
        }
      }
    });
  }
  if (!gameObj && dpCls?.name) {
    walkAll((n) => {
      if (gameObj) return false;
      if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.init?.type === 'NewExpression' && n.init.callee?.name === dpCls.name && !INVALID.has(n.id.name)) gameObj = n.id.name;
      else if (n.type === 'AssignmentExpression' && n.operator === '=' && n.left?.type === 'Identifier' && n.right?.type === 'NewExpression' && n.right.callee?.name === dpCls.name && !INVALID.has(n.left.name)) gameObj = n.left.name;
    });
  }
  if (!gameObj) {
    const ROOT_KEYS = new Set(['colors','SDK','audio','minimap','spookyNight','IDAllocator','textureBuilder','network','player','camera','loop','settings','map']);
    const counts = new Map();
    walkAll((n) => {
      if (n.type === 'MemberExpression' && !n.computed && n.object?.type === 'Identifier' && !INVALID.has(n.object.name) && ROOT_KEYS.has(n.property?.name)) {
        counts.set(n.object.name, (counts.get(n.object.name) || 0) + 1);
      }
    });
    let best = 0; for (const [k, c] of counts) if (c > best) { best = c; gameObj = k; }
  }

  let entityMapCls = null;
  for (const cls of classes) {
    if (!cls.ctor || !cls.name) continue;
    let hasI32 = false;
    walk(cls.ctor.value.body, (n) => {
      if (n.type === 'NewExpression' && n.callee?.type === 'Identifier' && n.callee.name === 'Int32Array') { hasI32 = true; return false; }
    });
    if (hasI32) { entityMapCls = cls.name; break; }
  }

  const camFields = { sizeVec: null, left: null, right: null, top: null, bottom: null };
  function isDivBy2AndZoom(expr) {
    if (!expr || expr.type !== 'BinaryExpression' || expr.operator !== '/') return null;
    const isThisZoom = (n) => isThisMember(n, 'zoom') !== null;
    const isLit2 = (n) => n?.type === 'Literal' && n.value === 2;
    const checkSv = (n) => (n?.type === 'MemberExpression' && !n.computed && (n.property?.name === 'x' || n.property?.name === 'y') && isThisMember(n.object))
      ? { sizeVec: memberProp(n.object), axis: n.property.name } : null;
    if (isThisZoom(expr.right) && expr.left?.type === 'BinaryExpression' && expr.left.operator === '/' && isLit2(expr.left.right)) return checkSv(expr.left.left);
    if (isLit2(expr.right) && expr.left?.type === 'BinaryExpression' && expr.left.operator === '/' && isThisZoom(expr.left.right)) return checkSv(expr.left.left);
    return null;
  }
  for (const cls of classes) {
    for (const m of cls.methods) {
      const varMap = new Map(), assigns = {};
      walk(m.value.body, (n) => {
        if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && n.init) {
          const sv = isDivBy2AndZoom(n.init); if (sv) varMap.set(n.id.name, sv);
        }
        if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left)) {
          const prop = memberProp(n.left), r = n.right;
          if (r?.type === 'BinaryExpression' && (r.operator === '-' || r.operator === '+') &&
              r.left?.type === 'MemberExpression' && !r.left.computed && isThisMember(r.left.object, 'position') &&
              (r.left.property?.name === 'x' || r.left.property?.name === 'y') && r.right?.type === 'Identifier' && varMap.has(r.right.name)) {
            camFields.sizeVec = varMap.get(r.right.name).sizeVec;
            if (r.left.property.name === 'x') { if (r.operator === '-') assigns.left = prop; else assigns.right = prop; }
            else { if (r.operator === '-') assigns.top = prop; else assigns.bottom = prop; }
          }
        }
      });
      if (assigns.left && assigns.right && assigns.top && assigns.bottom) { Object.assign(camFields, assigns); break; }
    }
    if (camFields.left) break;
  }
  if (!camFields.sizeVec) walkAll((n) => { if (camFields.sizeVec) return false; const sv = isDivBy2AndZoom(n); if (sv) { camFields.sizeVec = sv.sizeVec; return false; } });
  if (!camFields.left) {
    for (const cls of classes) {
      for (const m of cls.methods) {
        const negs = [], poss = [];
        walk(m.value.body, (n) => {
          if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left)) {
            if (isInfinityExpr(n.right, true)) negs.push(memberProp(n.left));
            else if (isInfinityExpr(n.right, false)) poss.push(memberProp(n.left));
          }
        });
        if (negs.length >= 2 && poss.length >= 2) { camFields.left = negs[0]; camFields.top = negs[1]; camFields.right = poss[0]; camFields.bottom = poss[1]; break; }
      }
      if (camFields.left) break;
    }
  }

  if (!gpConfig) {
    const cfgCounts = new Map();
    walkAll((n) => {
      if (n.type === 'MemberExpression' && !n.computed &&
          (n.property?.name === 's3PublicUrl' || n.property?.name === 'axisURL') &&
          n.object?.type === 'MemberExpression' && !n.object.computed && n.object.property?.name) {
        const nm = n.object.property.name; cfgCounts.set(nm, (cfgCounts.get(nm) || 0) + 1);
      }
    });
    let best = 0; for (const [k, c] of cfgCounts) if (c > best) { best = c; gpConfig = k; }
  }

  let gpPlayer = null, gpPlayerId = null, gpSetPlayer = null;
  walkAll((n) => {
    if (gpPlayer) return false;
    if ((n.type === 'MethodDefinition' || n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression') && (n.value || n).params?.length === 1) {
      const fn = n.value || n;
      const paramName = fn.params[0]?.type === 'Identifier' ? fn.params[0].name : null;
      if (!paramName) return;
      const stmts = flattenStmts(fn.body);
      if (stmts.length >= 2 && stmts[0].type === 'IfStatement') {
        let hasAnimal = false, hasRes = false;
        walk(stmts[0].test, (t) => {
          if (t.type === 'BinaryExpression' && (t.operator === '!==' || t.operator === '!=') &&
              t.left?.type === 'MemberExpression' && memberProp(t.left) === 'type' &&
              t.left.object?.type === 'Identifier' && t.left.object.name === paramName && strVal(t.right) === 'animal') hasAnimal = true;
          if (t.type === 'MemberExpression' && memberProp(t) === 'animalResource') hasRes = true;
        });
        if (hasAnimal && hasRes) {
          for (const st of stmts.slice(1, 3)) {
            const expr = st.type === 'ExpressionStatement' ? st.expression : null;
            if (expr?.type === 'AssignmentExpression' && expr.operator === '=' && isThisMember(expr.left) && expr.right?.type === 'Identifier' && expr.right.name === paramName) {
              gpPlayer = memberProp(expr.left); return false;
            }
          }
        }
      }
    }
  });
  walkAll((n) => {
    if (gpPlayerId && gpSetPlayer) return false;
    if (n.type === 'MethodDefinition' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration') {
      const body = (n.value || n).body; let hasResBar = false;
      walk(body, (x) => { if (x.type === 'MemberExpression' && x.computed && memberProp(x.object) === 'resourceBar' && memberProp(x.property) === 'type') { hasResBar = true; return false; } });
      if (!hasResBar) return;
      walk(body, (x) => {
        if (x.type === 'LogicalExpression' && x.operator === '&&' &&
            x.left?.type === 'BinaryExpression' && x.left.operator === '===' && isThisMember(x.left.left, 'id') &&
            x.left.right?.type === 'MemberExpression' && !x.left.right.computed &&
            x.right?.type === 'CallExpression' && x.right.arguments?.length === 1 && x.right.arguments[0]?.type === 'ThisExpression' &&
            x.right.callee?.type === 'MemberExpression' && !x.right.callee.computed) {
          gpPlayerId = memberProp(x.left.right); gpSetPlayer = memberProp(x.right.callee); return false;
        }
      });
    }
  });

  let chatSyms = { sendFn: null, pkt: null, key: null };
  function findChatSendCall(fnNode) {
    let found = null;
    walk(fnNode, (c) => {
      if (found) return false;
      if (c.type === 'CallExpression' && c.callee?.type === 'MemberExpression' && !c.callee.computed &&
          c.arguments?.length === 2 && c.arguments[0]?.type === 'Literal' && typeof c.arguments[0].value === 'number' &&
          c.arguments[1]?.type === 'ObjectExpression' && c.arguments[1].properties?.length === 1) {
        const pKey = getKeyName(c.arguments[1].properties[0]), fnName = memberProp(c.callee);
        if (pKey && fnName) { found = { sendFn: fnName, pkt: c.arguments[0].value, key: pKey }; return false; }
      }
    });
    return found;
  }
  walkAll((n) => {
    if (chatSyms.sendFn) return false;
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'MethodDefinition') {
      const target = n.value || n; let hasLoginReq = false;
      walk(target.body, (x) => { if (strVal(x) === 'hud:chat.loginRequired') { hasLoginReq = true; return false; } });
      if (hasLoginReq) { const hit = findChatSendCall(target.body); if (hit) { chatSyms = hit; return false; } }
    }
  });
  if (!chatSyms.sendFn) {
    walkAll((n) => {
      if (chatSyms.sendFn) return false;
      if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'MethodDefinition') {
        const target = n.value || n; let hasClick = false, hasTrim = false;
        walk(target.body, (x) => {
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'play' && strVal(x.arguments?.[0]) === 'click') hasClick = true;
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'trim') hasTrim = true;
        });
        if (hasClick && hasTrim) { const hit = findChatSendCall(target.body); if (hit) { chatSyms = hit; return false; } }
      }
    });
  }

  let wbClsObj = null;
  for (const cls of classes) {
    if (!cls.superName) continue;
    const hasProp = cls.props.some((p) => getKeyName(p) === 'skinAnimator');
    let hasAssign = false;
    if (!hasProp) walk(cls.node.body, (x) => { if (isThisMember(x, 'skinAnimator')) { hasAssign = true; return false; } });
    if (hasProp || hasAssign) { wbClsObj = cls; break; }
  }
  const wbCls = wbClsObj?.name || null;
  const ivClsObj = wbClsObj?.superName ? classes.find((c) => c.name === wbClsObj.superName) : null;
  const baseFieldsSet = new Set();
  for (const clsObj of [ivClsObj, wbClsObj]) {
    if (!clsObj) continue;
    for (const p of clsObj.props) { if (!p.static) { const k = getKeyName(p); if (k && !k.startsWith('#')) baseFieldsSet.add(k); } }
    walk(clsObj.node.body, (n) => {
      if (n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left)) {
        const nm = memberProp(n.left); if (nm && !nm.startsWith('#')) baseFieldsSet.add(nm);
      }
    });
  }

  let resDot = null, badge = null, animUpdate = null, holeVis = null;
  walkAll((n) => {
    if (resDot) return false;
    if (n.type === 'CallExpression' && memberProp(n.callee) === 'addChild' && isThisMember(n.callee.object, 'container') &&
        n.arguments?.length === 5 && isThisMember(n.arguments[0], 'body') && isThisMember(n.arguments[1], 'name') &&
        isThisMember(n.arguments[2], 'arenaWins') && isThisMember(n.arguments[3]) && isThisMember(n.arguments[4], 'HUD')) {
      resDot = memberProp(n.arguments[3]); return false;
    }
  });
  if (!resDot) {
    walkAll((n) => {
      if (resDot) return false;
      if (n.type === 'AssignmentExpression' && n.operator === '=' &&
          n.left?.type === 'MemberExpression' && memberProp(n.left) === 'tint' && isThisMember(n.left.object) &&
          n.right?.type === 'MemberExpression' && n.right.computed && memberProp(n.right.object) === 'resourceBar') {
        resDot = memberProp(n.left.object); return false;
      }
    });
  }
  walkAll((n) => {
    if (badge) return false;
    if (n.type === 'IfStatement' && n.test?.type === 'BinaryExpression' && n.test.operator === '!==' &&
        isThisMember(n.test.left) && n.test.right?.type === 'Literal' && n.test.right.value === null) {
      let hasHalf4 = false;
      walk(n.consequent, (x) => {
        if (x.type === 'BinaryExpression' && x.operator === '+' && x.right?.value === 4 &&
            x.left?.type === 'BinaryExpression' && x.left.operator === '/' && x.left.right?.value === 2 &&
            x.left.left?.type === 'MemberExpression' && memberProp(x.left.left) === 'width' && isThisMember(x.left.left.object, 'name')) {
          hasHalf4 = true; return false;
        }
      });
      if (hasHalf4) { badge = memberProp(n.test.left); return false; }
    }
  });
  if (wbClsObj) {
    for (const m of wbClsObj.methods) {
      const stmts = flattenStmts(m.value.body);
      if (stmts[0]?.type === 'IfStatement' && stmts[0].test?.type === 'UnaryExpression' && stmts[0].test.operator === '!' &&
          isThisMember(stmts[0].test.argument, 'skinAnimator')) {
        let hasUpd = false;
        walk(m.value.body, (x) => { if (x.type === 'CallExpression' && memberProp(x.callee) === 'update' && isThisMember(x.callee.object, 'skinAnimator')) { hasUpd = true; return false; } });
        if (hasUpd && m.key?.name) { animUpdate = m.key.name; break; }
      }
    }
  }
  walkAll((n) => {
    if (holeVis) return false;
    if (n.type === 'LogicalExpression' && n.operator === '&&' && isThisMember(n.left, 'hole')) {
      walk(n.right, (x) => {
        if (x.type === 'AssignmentExpression' && isThisMember(x.left) && x.right?.type === 'CallExpression' && memberProp(x.right.callee) === 'readBoolean') {
          holeVis = memberProp(x.left); return false;
        }
      });
    }
  });
  if (!holeVis) {
    walkAll((n) => {
      if (holeVis) return false;
      if (n.type === 'LogicalExpression' && n.operator === '&&' &&
          n.left?.type === 'LogicalExpression' && n.left.operator === '&&' &&
          isThisMember(n.left.left, 'hole') &&
          n.left.right?.type === 'UnaryExpression' && n.left.right.operator === '!' &&
          isThisMember(n.left.right.argument)) {
        let hasThisHole = false;
        walk(n.right, (x) => { if (isThisMember(x, 'hole')) { hasThisHole = true; return false; } });
        if (hasThisHole) { holeVis = memberProp(n.left.right.argument); return false; }
      }
      if ((n.type === 'IfStatement' || n.type === 'ConditionalExpression') &&
          n.test?.type === 'LogicalExpression' && n.test.operator === '&&' &&
          isThisMember(n.test.left, 'hole') &&
          n.test.right?.type === 'UnaryExpression' && n.test.right.operator === '!' &&
          isThisMember(n.test.right.argument)) {
        let hasThisHole = false;
        walk(n.consequent, (x) => { if (isThisMember(x, 'hole')) { hasThisHole = true; return false; } });
        if (hasThisHole) { holeVis = memberProp(n.test.right.argument); return false; }
      }
    });
  }

  let opacityGetter = null, divingAlphaGetter = null, entTick = null, netCls = null, setOwnerPosFn = null;
  let speedProp = null, boostingProp = null, lowResProp = null, hpHeightProp = null, roundRectFn = null, p1BitesProp = null, p2BitesProp = null;
  if (wbClsObj) {
    for (const m of wbClsObj.methods) {
      if (m.kind === 'get' && m.key?.name) {
        let hasHole = false, hasFennecOrPt3 = false, hasDiving = false, hasPt15 = false;
        walk(m.value.body, (x) => {
          if (isThisMember(x, 'hole')) hasHole = true;
          if (x.type === 'MemberExpression' && memberProp(x) === 'fennec_fox') hasFennecOrPt3 = true;
          if (x.type === 'AssignmentExpression' && x.operator === '*=' && x.right?.type === 'Literal' && Math.abs(x.right.value - 0.3) < 1e-6) hasFennecOrPt3 = true;
          if (x.type === 'MemberExpression' && memberProp(x) === 'diving' && x.object && isThisMember(x.object, 'effects')) hasDiving = true;
          if (x.type === 'AssignmentExpression' && x.operator === '*=' && x.right?.type === 'Literal' && Math.abs(x.right.value - 0.15) < 1e-6) hasPt15 = true;
        });
        if (hasHole && hasFennecOrPt3 && !opacityGetter) opacityGetter = m.key.name;
        if (hasDiving && hasPt15 && !divingAlphaGetter) divingAlphaGetter = m.key.name;
      }
    }
  }
  if (ivClsObj) {
    const renM = ivClsObj.methods.find((m) => m.kind === 'get' && m.key?.name === 'renderable');
    if (renM) {
      walk(renM.value.body, (x) => {
        if (entTick) return false;
        if (x.type === 'BinaryExpression' && x.operator === '===' &&
            isThisMember(x.left) && x.right?.type === 'MemberExpression' && !x.right.computed &&
            x.right.object?.type === 'Identifier' && memberProp(x.left) === memberProp(x.right)) {
          entTick = memberProp(x.left);
          netCls = x.right.object.name;
          return false;
        }
      });
    }
    for (const m of ivClsObj.methods) {
      if (m.static || m.kind !== 'method' || !m.key?.name || m.value.params.length !== 1 || m.value.params[0]?.type !== 'Identifier') continue;
      const pName = m.value.params[0].name;
      let hasPrevSet = false, hasPosSet = false, hasContSet = false;
      walk(m.value.body, (x) => {
        if (x.type === 'CallExpression' && x.callee?.type === 'MemberExpression' && memberProp(x.callee) === 'set') {
          const obj = x.callee.object;
          if (obj?.type === 'MemberExpression' && memberProp(obj) === 'position' && isThisMember(obj.object, 'previous') &&
              x.arguments?.length === 1 && x.arguments[0]?.type === 'Identifier' && x.arguments[0].name === pName) {
            hasPrevSet = true;
          } else if (isThisMember(obj, 'position') &&
              x.arguments?.length === 1 && x.arguments[0]?.type === 'Identifier' && x.arguments[0].name === pName) {
            hasPosSet = true;
          } else if (obj?.type === 'MemberExpression' && memberProp(obj) === 'position' && isThisMember(obj.object, 'container') &&
              x.arguments?.length === 2) {
            hasContSet = true;
          }
        }
      });
      if (hasPrevSet && hasPosSet && hasContSet) { setOwnerPosFn = m.key.name; break; }
    }
  }
  let inViewFn = null, hideBaseProp = null, fxVisFn = null, gfxArr = null;
  for (const clsObj of [ivClsObj, wbClsObj]) {
    if (!clsObj || inViewFn) break;
    for (const m of clsObj.methods) {
      if (m.static || m.kind !== 'method' || !m.key?.name || m.value.params.length !== 0) continue;
      let hasL = false, hasR = false, hasT = false, hasB = false, hasPos = false;
      walk(m.value.body, (x) => {
        if (x.type === 'MemberExpression' && !x.computed) {
          const p = memberProp(x);
          if (camFields.left && p === camFields.left) hasL = true;
          if (camFields.right && p === camFields.right) hasR = true;
          if (camFields.top && p === camFields.top) hasT = true;
          if (camFields.bottom && p === camFields.bottom) hasB = true;
          if (isThisMember(x, 'position')) hasPos = true;
        }
      });
      if (hasPos && ((hasL && hasR) || (hasT && hasB))) { inViewFn = m.key.name; break; }
    }
  }
  const HIDE_BASE_SKIP = new Set([
    'flying', 'usingAbility1', 'sprites', 'hole', 'spawned', 'destroyed', 'visible',
    'base', 'diving', 'parked', 'shivering', 'skin', 'body', 'container', 'effects', 'skinAnimator',
  ]);
  const scanHideBase = (root) => {
    walk(root, (x) => {
      if (hideBaseProp) return false;
      if (x.type === 'LogicalExpression' || x.type === 'AssignmentExpression' || x.type === 'IfStatement') {
        let hasFly = false, hasAb1 = false;
        const candidates = [];
        walk(x, (y) => {
          if (isThisMember(y)) {
            const p = memberProp(y);
            if (p === 'flying') hasFly = true;
            else if (p === 'usingAbility1') hasAb1 = true;
            else if (p && !HIDE_BASE_SKIP.has(p) && !p.startsWith('#')) candidates.push(p);
          }
        });
        if (hasFly && hasAb1 && candidates.length > 0) {
          let onlySmallExpr = false;
          if (x.type === 'LogicalExpression') onlySmallExpr = true;
          else if (x.type === 'AssignmentExpression' && x.left?.type === 'MemberExpression' && memberProp(x.left) === 'visible' && isThisMember(x.left.object, 'base')) onlySmallExpr = true;
          else if (x.type === 'IfStatement') {
            let tFly = false, tAb1 = false;
            const tc = [];
            walk(x.test, (y) => {
              if (isThisMember(y)) {
                const p = memberProp(y);
                if (p === 'flying') tFly = true;
                else if (p === 'usingAbility1') tAb1 = true;
                else if (p && !HIDE_BASE_SKIP.has(p) && !p.startsWith('#')) tc.push(p);
              }
            });
            if (tFly && tAb1 && tc.length > 0) { hideBaseProp = tc[0]; return false; }
          }
          if (onlySmallExpr) { hideBaseProp = candidates[0]; return false; }
        }
      }
    });
  };
  if (wbClsObj) scanHideBase(wbClsObj.node.body);
  if (!hideBaseProp) walkAll((n) => { if (!hideBaseProp) scanHideBase(n); else return false; });
  for (const cls of classes) {
    if (fxVisFn) break;
    const hasAttach = cls.methods.some((m) => m.key?.name === 'attach');
    const hasDetach = cls.methods.some((m) => m.key?.name === 'detach');
    const renM = cls.methods.find((m) => m.key?.name === 'render');
    if (!hasAttach || !hasDetach || !renM) continue;
    const zeroArgNames = new Set(
      cls.methods.filter((m) => !m.static && m.kind === 'method' && m.value.params.length === 0 && m.key?.name).map((m) => m.key.name),
    );
    walk(renM.value.body, (x) => {
      if (fxVisFn) return false;
      if (x.type === 'UnaryExpression' && x.operator === '!' && x.argument?.type === 'CallExpression' &&
          isThisMember(x.argument.callee) && x.argument.arguments.length === 0) {
        const fn = memberProp(x.argument.callee);
        if (zeroArgNames.has(fn)) { fxVisFn = fn; return false; }
      }
    });
    if (!fxVisFn) {
      for (const m of cls.methods) {
        if (!zeroArgNames.has(m.key?.name)) continue;
        let usesEntity = false;
        walk(m.value.body, (x) => { if (isThisMember(x, 'entity')) { usesEntity = true; return false; } });
        if (usesEntity) { fxVisFn = m.key.name; break; }
      }
    }
  }
  for (const clsObj of [ivClsObj, wbClsObj]) {
    if (!clsObj || gfxArr) break;
    const arrCandidates = new Set();
    for (const p of clsObj.props) {
      if (!p.static && p.value?.type === 'ArrayExpression' && p.value.elements.length === 0) {
        const k = getKeyName(p);
        if (k && !k.startsWith('#')) arrCandidates.add(k);
      }
    }
    walk(clsObj.node.body, (x) => {
      if (x.type === 'AssignmentExpression' && x.operator === '=' && isThisMember(x.left) &&
          x.right?.type === 'ArrayExpression' && x.right.elements.length === 0) {
        const k = memberProp(x.left);
        if (k && !k.startsWith('#')) arrCandidates.add(k);
      }
    });
    for (const k of arrCandidates) {
      if (gfxArr) break;
      let hasDestroyOrGfxPush = false;
      walk(clsObj.node.body, (x) => {
        if (hasDestroyOrGfxPush) return false;
        if (x.type === 'CallExpression' && memberProp(x.callee) === 'push' && isThisMember(x.callee.object, k)) {
          const arg = x.arguments?.[0];
          if (arg?.type === 'NewExpression' || (arg?.type === 'MemberExpression' && memberProp(arg) === 'context')) {
            hasDestroyOrGfxPush = true;
            return false;
          }
          walk(clsObj.node.body, (d) => {
            if (d.type === 'CallExpression' && memberProp(d.callee) === 'destroy') { hasDestroyOrGfxPush = true; return false; }
          });
        }
      });
      if (hasDestroyOrGfxPush) gfxArr = k;
    }
  }
  walkAll((n) => {
    if (!speedProp && n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left) &&
        n.right?.type === 'BinaryExpression' && n.right.operator === '/' &&
        n.right.left?.type === 'CallExpression' && memberProp(n.right.left.callee) === 'distance' &&
        isThisMember(n.right.left.callee.object, 'position')) {
      speedProp = memberProp(n.left);
    }
    if (!boostingProp && n.type === 'AssignmentExpression' && n.operator === '=' && isThisMember(n.left) &&
        n.right?.type === 'MemberExpression' && !n.right.computed && memberProp(n.right) === 'boosting' &&
        isThisMember(n.right.object, 'status')) {
      boostingProp = memberProp(n.left);
    }
    if (!lowResProp && (n.type === 'SequenceExpression' || n.type === 'BlockStatement')) {
      const items = n.type === 'SequenceExpression'
        ? n.expressions
        : n.body.map((s) => (s.type === 'ExpressionStatement' ? s.expression : null));
      for (let i = 0; i + 1 < items.length; i++) {
        const a = items[i], b = items[i + 1];
        if (a?.type === 'AssignmentExpression' && a.operator === '=' && isThisMember(a.left) &&
            b?.type === 'AssignmentExpression' && b.operator === '=' && isThisMember(b.left, 'shivering')) {
          lowResProp = memberProp(a.left);
          break;
        }
      }
    }
    if (!lowResProp && n.type === 'BlockStatement' && Array.isArray(n.body)) {
      for (let i = 0; i + 1 < n.body.length; i++) {
        const s0 = n.body[i], s1 = n.body[i + 1];
        if (s0?.type === 'IfStatement' && s0.consequent?.type === 'ReturnStatement' && s0.consequent.argument?.value === null &&
            s0.test?.type === 'LogicalExpression' && s0.test.operator === '||' &&
            s0.test.left?.type === 'UnaryExpression' && s0.test.left.operator === '!' && s0.test.left.argument?.type === 'Identifier' &&
            s0.test.right?.type === 'UnaryExpression' && s0.test.right.operator === '!' &&
            memberProp(s0.test.right.argument) === 'spawned' && s0.test.right.argument.object?.name === s0.test.left.argument.name &&
            s1?.type === 'IfStatement' && s1.test?.type === 'UnaryExpression' && s1.test.operator === '!' &&
            s1.test.argument?.type === 'MemberExpression' && !s1.test.argument.computed &&
            s1.test.argument.object?.name === s0.test.left.argument.name) {
          lowResProp = memberProp(s1.test.argument);
          break;
        }
      }
    }
    if (!hpHeightProp && n.type === 'AssignmentExpression' && n.operator === '=' &&
        n.left?.type === 'MemberExpression' && memberProp(n.left) === 'y' && isThisMember(n.left.object, 'health') &&
        n.right?.type === 'BinaryExpression' && n.right.operator === '-' && n.right.right?.type === 'Literal' && n.right.right.value === 4 &&
        n.right.left?.type === 'BinaryExpression' && n.right.left.operator === '/' && n.right.left.right?.type === 'Literal' && n.right.left.right.value === 2 &&
        n.right.left.left?.type === 'UnaryExpression' && n.right.left.left.operator === '-' &&
        n.right.left.left.argument?.type === 'BinaryExpression' && n.right.left.left.argument.operator === '+' &&
        n.right.left.left.argument.left?.type === 'MemberExpression' && memberProp(n.right.left.left.argument.left) === 'y' &&
        isThisMember(n.right.left.left.argument.left.object, 'size') &&
        isThisMember(n.right.left.left.argument.right)) {
      hpHeightProp = memberProp(n.right.left.left.argument.right);
    }
    if (!roundRectFn && n.type === 'CallExpression' && n.callee?.type === 'MemberExpression' && !n.callee.computed &&
        n.callee.object?.type === 'MemberExpression' && memberProp(n.callee.object) === 'wrapper' &&
        isThisMember(n.callee.object.object, 'health') && n.arguments?.length >= 5 &&
        n.arguments[0]?.type === 'Literal' && n.arguments[0].value === 0 &&
        n.arguments[1]?.type === 'Literal' && n.arguments[1].value === 0 &&
        n.arguments[2]?.type === 'MemberExpression' && memberProp(n.arguments[2]) === 'x' &&
        n.arguments[2].object?.type === 'MemberExpression' && memberProp(n.arguments[2].object) === 'size' &&
        isThisMember(n.arguments[2].object.object, 'health') &&
        n.arguments[3]?.type === 'MemberExpression' && memberProp(n.arguments[3]) === 'y' &&
        n.arguments[3].object?.type === 'MemberExpression' && memberProp(n.arguments[3].object) === 'size' &&
        isThisMember(n.arguments[3].object.object, 'health')) {
      roundRectFn = memberProp(n.callee);
    }
    if ((!p1BitesProp || !p2BitesProp) && n.type === 'TemplateLiteral' && Array.isArray(n.quasis) && Array.isArray(n.expressions)) {
      const bIdx = n.quasis.findIndex((q) => q.value?.raw?.includes('Bites:'));
      if (bIdx >= 0 && bIdx < n.expressions.length && isThisMember(n.expressions[bIdx])) {
        const bProp = memberProp(n.expressions[bIdx]);
        let isP1 = false, isP2 = false;
        for (const ex of n.expressions) {
          walk(ex, (x) => {
            if (isThisMember(x, 'player1')) isP1 = true;
            if (isThisMember(x, 'player2')) isP2 = true;
          });
        }
        if (isP1 && !p1BitesProp) p1BitesProp = bProp;
        if (isP2 && !p2BitesProp) p2BitesProp = bProp;
      }
    }
  });

  let skinPath = null, speciesEnum = null, texLoad = null, hudState = null, fbPathFn = null, skinUnloadFn = null;
  if (wbClsObj) {
    for (const m of wbClsObj.methods) {
      if (m.static && m.key?.name && m.value.params.length === 1) {
        let hasItems = false;
        walk(m.value.body, (x) => {
          if (x.type === 'TemplateLiteral' && x.quasis.some((q) => q.value.raw.includes('/items/'))) { hasItems = true; return false; }
          const sv = strVal(x); if (sv && sv.includes('/items/')) { hasItems = true; return false; }
        });
        if (hasItems) skinUnloadFn = m.key.name;
      }
      if (!skinPath && m.kind === 'get' && m.key?.name) {
        let hasS3 = false, spEnum = null;
        walk(m.value.body, (x) => {
          if (x.type === 'ReturnStatement' && x.argument?.type === 'TemplateLiteral') {
            const rawJoined = x.argument.quasis.map((q) => q.value.raw).join('');
            if (x.argument.expressions.some((ex) => memberProp(ex) === 's3PublicUrl') && rawJoined.includes('/items/')) hasS3 = true;
          }
          if (x.type === 'MemberExpression' && x.computed && x.object?.type === 'Identifier' && isThisMember(x.property, 'species')) spEnum = x.object.name;
        });
        if (hasS3 && spEnum) { skinPath = m.key.name; speciesEnum = spEnum; }
      }
    }
    const setSkinAnimM = wbClsObj.methods.find((m) => m.key?.name === 'setSkinAnimation');
    if (setSkinAnimM) {
      walk(setSkinAnimM.value.body, (x) => {
        if (texLoad) return false;
        if (x.type === 'ArrowFunctionExpression' && x.body?.type === 'CallExpression' && x.body.callee?.type === 'Identifier') { texLoad = x.body.callee.name; return false; }
      });
    }
  }
  if (!speciesEnum) {
    walkAll((n) => {
      if (speciesEnum) return false;
      if ((n.type === 'VariableDeclarator' || n.type === 'AssignmentExpression')) {
        const idNode = n.type === 'VariableDeclarator' ? n.id : n.left;
        const valNode = n.type === 'VariableDeclarator' ? n.init : n.right;
        if (idNode?.type === 'Identifier' && valNode?.type === 'FunctionExpression') {
          let hit = false;
          walk(valNode.body, (x) => { if (x.type === 'AssignmentExpression' && strVal(x.right) === 'mouse' && x.left?.type === 'MemberExpression' && memberProp(x.left.property) === 'mouse') { hit = true; return false; } });
          if (hit) { speciesEnum = idNode.name; return false; }
        }
      }
    });
  }
  if (!texLoad) {
    walkAll((n) => {
      if (texLoad) return false;
      if (n.type === 'FunctionDeclaration' && n.async && n.id?.name) {
        let hasPh = false;
        walk(n.body, (x) => {
          const sv = strVal(x); if (sv && sv.includes('placeholder.webp')) { hasPh = true; return false; }
          if (x.type === 'TemplateLiteral' && x.quasis.some((q) => q.value.raw.includes('placeholder.webp'))) { hasPh = true; return false; }
        });
        if (hasPh) { texLoad = n.id.name; return false; }
      }
    });
  }
  walkAll((n) => {
    if (hudState) return false;
    if (n.type === 'VariableDeclarator' || n.type === 'AssignmentExpression') {
      const idNode = n.type === 'VariableDeclarator' ? n.id : n.left;
      const valNode = n.type === 'VariableDeclarator' ? n.init : n.right;
      if (idNode?.type === 'Identifier' && valNode?.type === 'CallExpression' && valNode.arguments?.[0]?.type === 'ObjectExpression') {
        const props = valNode.arguments[0].properties;
        const pM = props.find((p) => getKeyName(p) === 'mirror'), pD = props.find((p) => getKeyName(p) === 'pressingDash');
        if (pM && pD && isBoolLit(pM.value, false) && isBoolLit(pD.value, false)) { hudState = idNode.name; return false; }
      }
    }
  });
  for (const cls of classes) {
    for (const m of cls.methods) {
      if (m.value.async && m.value.params.length === 0 && m.key?.name) {
        const stmts = flattenStmts(m.value.body);
        if (stmts[0]?.type === 'IfStatement' && stmts[0].test?.type === 'UnaryExpression' && stmts[0].test.operator === '!' &&
            isThisMember(stmts[0].test.argument, 'skin') && stmts[0].consequent?.type === 'ReturnStatement') {
          const ret = stmts[0].consequent.argument;
          if (ret?.type === 'BinaryExpression' && ret.operator === '+' && isThisMember(ret.left)) { fbPathFn = m.key.name; break; }
        }
      }
    }
    if (fbPathFn) break;
  }

  let mlFlag = null, mlSend = null, mlRate = null, mlNext = null, mlPos = null,
      mlS2W = null, mlPxPrev = null, mlPyPrev = null,
      mlLPkt = null, mlLKey = null, mlPPkt = null, mlPxKey = null, mlPyKey = null;
  if (!mlInput) {
    walkAll((n) => {
      if (mlInput) return false;
      if (n.type === 'MemberExpression' && memberProp(n) === 'pointerPosition' && n.object?.type === 'MemberExpression' && !n.object.computed) {
        mlInput = memberProp(n.object); return false;
      }
    });
  }
  walkAll((n) => {
    if (mlFlag && mlLPkt !== null) return false;
    if (n.type === 'MethodDefinition' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      const target = n.value || n; let hasLock = false;
      walk(target.body, (x) => { if (x.type === 'CallExpression' && strVal(x.arguments?.[0]) === 'lockMoves') { hasLock = true; return false; } });
      if (!hasLock) return;
      walk(target.body, (ifn) => {
        if (ifn.type !== 'IfStatement') return;
        let uses = false;
        walk(ifn.test, (x) => { if (x.type === 'CallExpression' && strVal(x.arguments?.[0]) === 'lockMoves') { uses = true; return false; } });
        if (!uses) return;
        walk(ifn.consequent, (x) => {
          if (x.type === 'AssignmentExpression' && x.operator === '=' && x.left?.type === 'MemberExpression' && !x.left.computed &&
              x.right?.type === 'UnaryExpression' && x.right.operator === '!' && memberProp(x.right.argument) === memberProp(x.left)) {
            mlFlag = memberProp(x.left);
          }
          if (x.type === 'CallExpression' && x.arguments?.length === 2 && x.arguments[0]?.type === 'Literal' && typeof x.arguments[0].value === 'number' &&
              x.arguments[1]?.type === 'ObjectExpression' && x.arguments[1].properties?.length === 1) {
            mlLPkt = x.arguments[0].value; mlLKey = getKeyName(x.arguments[1].properties[0]);
          }
        });
      });
    }
  });
  let cpClass = null;
  for (const cls of classes) {
    for (const m of cls.methods) {
      walk(m.value.body, (call) => {
        if (mlSend) return false;
        if (call.type === 'CallExpression' && call.callee?.name === 'setInterval' && call.arguments?.[0]?.body) {
          let hasPerf = false, nextP = null, sendF = null;
          walk(call.arguments[0].body, (x) => {
            if (x.type === 'CallExpression' && memberProp(x.callee) === 'now' && x.callee.object?.name === 'performance') hasPerf = true;
            if (x.type === 'BinaryExpression' && x.operator === '>=' && x.right?.type === 'BinaryExpression' && x.right.operator === '-' &&
                isThisMember(x.right.left) && x.right.right?.value === 1) nextP = memberProp(x.right.left);
            if (x.type === 'CallExpression' && isThisMember(x.callee) && x.arguments?.length === 1) sendF = memberProp(x.callee);
          });
          if (hasPerf && nextP && sendF) { mlNext = nextP; mlSend = sendF; cpClass = cls; return false; }
        }
      });
      if (mlSend) break;
    }
    if (mlSend) break;
  }
  if (cpClass && mlSend) {
    const sendM = cpClass.methods.find((m) => m.key?.name === mlSend);
    if (sendM) {
      walk(sendM.value.body, (x) => {
        if (mlRate) return false;
        if (x.type === 'BinaryExpression' && x.operator === '/' && x.left?.type === 'Literal' && x.left.value === 1000 &&
            x.right?.type === 'CallExpression' && isThisMember(x.right.callee)) {
          mlRate = memberProp(x.right.callee); return false;
        }
      });
    }
  }
  for (const cls of classes) {
    for (const m of cls.methods) {
      let s2w = null, pPos = null, px = null, py = null, ppkt = null, pxk = null, pyk = null;
      walk(m.value.body, (x) => {
        if (x.type === 'CallExpression' && x.callee?.type === 'MemberExpression' && !x.callee.computed &&
            x.arguments?.length === 1 && isThisMember(x.arguments[0])) {
          const posC = memberProp(x.arguments[0]);
          if (posC && posC.toLowerCase().includes('pointer')) { s2w = memberProp(x.callee); pPos = posC; }
        }
        if (x.type === 'LogicalExpression' && x.operator === '&&' &&
            x.left?.type === 'LogicalExpression' && x.left.operator === '||' &&
            x.left.left?.type === 'BinaryExpression' && x.left.left.operator === '!==' && isThisMember(x.left.left.right) &&
            x.left.right?.type === 'BinaryExpression' && x.left.right.operator === '!==' && isThisMember(x.left.right.right)) {
          px = memberProp(x.left.left.right); py = memberProp(x.left.right.right);
          walk(x.right, (c) => {
            if (c.type === 'CallExpression' && c.arguments?.length === 2 && c.arguments[0]?.type === 'Literal' && typeof c.arguments[0].value === 'number' &&
                c.arguments[1]?.type === 'ObjectExpression' && c.arguments[1].properties?.length === 2) {
              ppkt = c.arguments[0].value; pxk = getKeyName(c.arguments[1].properties[0]); pyk = getKeyName(c.arguments[1].properties[1]); return false;
            }
          });
        }
      });
      if (s2w && pPos && px && py && ppkt !== null && pxk && pyk) {
        mlS2W = s2w; mlPos = pPos; mlPxPrev = px; mlPyPrev = py; mlPPkt = ppkt; mlPxKey = pxk; mlPyKey = pyk; break;
      }
    }
    if (mlPPkt !== null) break;
  }

  let mmClsObj = minimapClsName ? classes.find((c) => c.name === minimapClsName) : null;
  if (!mmClsObj) {
    mmClsObj = classes.find((c) => {
      let hasCircle = false, hasShapeW = false;
      walk(c.node.body, (x) => {
        if (strVal(x) === 'circle_32') hasCircle = true;
        if (x.type === 'MemberExpression' && memberProp(x) === 'width' && x.object?.type === 'MemberExpression' && memberProp(x.object) === 'shape') hasShapeW = true;
      });
      return hasCircle && hasShapeW;
    }) || null;
  }
  let mmWorldToMinimap = null, mmTex = null;
  if (mmClsObj) {
    for (const m of mmClsObj.methods) {
      if (m.key?.name === 'init') {
        walk(m.value.body, (x) => {
          if (x.type === 'AssignmentExpression' && isThisMember(x.left) && x.right?.type === 'AwaitExpression') {
            let hasC32 = false;
            walk(x.right, (a) => { if (strVal(a) === 'circle_32') { hasC32 = true; return false; } });
            if (hasC32) mmTex = memberProp(x.left);
          }
        });
      }
      if (m.key?.name && m.value.params?.length === 1 && !mmWorldToMinimap) {
        let divShapeW = false, retNew = false;
        walk(m.value.body, (x) => {
          if (x.type === 'BinaryExpression' && x.operator === '/' &&
              x.left?.type === 'MemberExpression' && isThisMember(x.left.object, 'sprite') && memberProp(x.left) === 'width' &&
              x.right?.type === 'MemberExpression' && memberProp(x.right) === 'width' &&
              x.right.object?.type === 'MemberExpression' && memberProp(x.right.object) === 'shape') {
            divShapeW = true;
          }
          if (x.type === 'ReturnStatement' && x.argument?.type === 'NewExpression' && x.argument.arguments?.length === 2) {
            retNew = true;
          }
        });
        if (divShapeW && retNew) mmWorldToMinimap = m.key.name;
      }
    }
  }

  let readerCls = null, batchFn = null, ucCls = null, bdCls = null, jdCls = null, dec1 = null, dec2 = null;
  for (const cls of classes) {
    if (!cls.name) continue;
    if (!readerCls && cls.methods.some((m) => m.static && m.key?.name === 'fromPrecision')) {
      readerCls = cls.name;
    }
    const onM = cls.methods.find((m) => m.static && m.key?.name === 'on');
    const decM = cls.methods.find((m) => m.static && m.key?.name === 'decode');
    const hdlM = cls.methods.find((m) => m.static && m.key?.name === 'handle');
    if (onM && decM && !ucCls) {
      ucCls = cls.name;
      walk(onM.value.body, (x) => {
        if (!dec2 && x.type === 'MemberExpression' && x.computed && x.object?.type === 'Identifier') {
          dec2 = x.object.name;
        }
      });
      walk(decM.value.body, (x) => {
        if (!batchFn && x.type === 'CallExpression' && x.callee?.type === 'Identifier' && x.arguments?.length >= 2) {
          batchFn = x.callee.name;
        }
      });
    } else if (onM && hdlM && !decM && !bdCls) {
      bdCls = cls.name;
      walk(onM.value.body, (x) => {
        if (!dec1 && x.type === 'MemberExpression' && x.computed && x.object?.type === 'Identifier') {
          dec1 = x.object.name;
        }
      });
    }
  }

  let specNetCls = null, sendStaticFn = null, enc = null, rawWs = null, subprotoFn = null;
  let fluxV4UrlFn = null, turnstileFn = null, appendTicketFn = null, platformFn = null, vidFn = null;
  let fluxV4Fn = null, clientVerFn = null;
  for (const cls of classes) {
    if (!cls.name) continue;
    const hasReadyClosed = cls.ctor && (() => {
      let hit = false;
      walk(cls.ctor.value.body, (x) => {
        if (x.type === 'AssignmentExpression' && isThisMember(x.left, 'readyState') && strVal(x.right) === 'closed') hit = true;
      });
      return hit;
    })();
    if (!hasReadyClosed) continue;
    specNetCls = cls.name;
    for (const m of cls.methods) {
      if (m.static && m.value.params?.length === 2) {
        let encObj = null;
        walk(m.value.body, (x) => {
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'encode' &&
              x.callee.object?.type === 'MemberExpression' && x.callee.object.computed && x.callee.object.object?.type === 'Identifier') {
            encObj = x.callee.object.object.name;
          }
        });
        if (encObj && m.key?.name) { sendStaticFn = m.key.name; enc = encObj; }
      }
      walk(m.value.body, (x) => {
        if (x.type === 'NewExpression' && x.callee?.type === 'Identifier' && x.arguments?.length === 2 &&
            x.arguments[1]?.type === 'CallExpression' && x.arguments[1].callee?.type === 'Identifier') {
          let hasTimeoutStr = false;
          walk(m.value.body, (y) => { if (strVal(y)?.includes('WebSocket upgrade timed out')) hasTimeoutStr = true; });
          if (hasTimeoutStr) { rawWs = x.callee.name; subprotoFn = x.arguments[1].callee.name; }
        }
      });
      if (m.value.async) {
        let hasDir = false;
        walk(m.value.body, (x) => { if (strVal(x) === 'https://directory.mope.io') hasDir = true; });
        if (hasDir) {
          walk(m.value.body, (x) => {
            if (x.type === 'CallExpression' && x.callee?.type === 'Identifier') {
              const nm = x.callee.name;
              if (!fluxV4UrlFn && x.arguments?.length === 1 && x.arguments[0]?.type === 'MemberExpression' && memberProp(x.arguments[0]) === 'wsUrl') {
                fluxV4UrlFn = nm;
              }
              if (!platformFn && x.arguments?.length === 0) {
                walkAll((p) => {});
              }
            }
            if (x.type === 'CallExpression' && memberProp(x.callee) === 'set' && x.arguments?.length === 2 && strVal(x.arguments[0]) === 'pf' && x.arguments[1]?.type === 'CallExpression' && x.arguments[1].callee?.type === 'Identifier') {
              platformFn = x.arguments[1].callee.name;
            }
          });
          walk(m.value.body, (x) => {
            if (!turnstileFn && x.type === 'CallExpression' && x.callee?.type === 'Identifier' &&
                x.arguments?.[0]?.type === 'ObjectExpression' && x.arguments[0].properties?.some((p) => getKeyName(p) === 'sitekey')) {
              turnstileFn = x.callee.name;
            }
            if (!appendTicketFn && x.type === 'NewExpression' && x.callee?.name === 'URL' &&
                x.arguments?.[0]?.type === 'ConditionalExpression' &&
                x.arguments[0].consequent?.type === 'CallExpression' &&
                x.arguments[0].consequent.callee?.type === 'Identifier' &&
                x.arguments[0].consequent.arguments?.length === 2) {
              appendTicketFn = x.arguments[0].consequent.callee.name;
            }
          });
          walk(m.value.body, (fnNode) => {
            if ((fnNode.type === 'ArrowFunctionExpression' || fnNode.type === 'FunctionExpression')) {
              let vidId = null;
              walk(fnNode.body, (c) => {
                if (c.type === 'CallExpression' && memberProp(c.callee) === 'set' && strVal(c.arguments?.[0]) === 'vid' && c.arguments?.[1]?.type === 'Identifier') {
                  vidId = c.arguments[1].name;
                }
              });
              if (vidId) {
                walk(fnNode.body, (vd) => {
                  if (vd.type === 'VariableDeclarator' && vd.id?.name === vidId && vd.init?.type === 'CallExpression' && vd.init.callee?.type === 'Identifier') {
                    vidFn = vd.init.callee.name;
                  }
                });
              }
            }
          });
        }
      }
    }
  }
  walkAll((n) => {
    if (fluxV4Fn && clientVerFn) return false;
    if (n.type === 'FunctionDeclaration' && n.async) {
      let hasJoin = false, v4ProofCall = null, cvCall = null;
      walk(n.body, (x) => {
        if (x.type === 'NewExpression' && strVal(x.arguments?.[0]) === 'join') hasJoin = true;
        if (x.type === 'AwaitExpression' && x.argument?.type === 'CallExpression' && x.argument.callee?.type === 'Identifier') {
          if (x.argument.arguments?.length === 0 && !cvCall) cvCall = x.argument.callee.name;
          if (x.argument.arguments?.length === 2 && !v4ProofCall) v4ProofCall = x.argument.callee.name;
        }
      });
      if (hasJoin && v4ProofCall && cvCall) { fluxV4Fn = v4ProofCall; clientVerFn = cvCall; return false; }
    }
  });

  let entityTypeEnum = null, foodEnum = null, abilEnum = null, wqProp = null;
  if (ivClsObj) {
    for (const m of ivClsObj.methods) {
      if (m.static) {
        let hasSw = false, etEnum = null, fEnum = null, aEnum = null;
        walk(m.value.body, (x) => {
          if (x.type === 'SwitchStatement') hasSw = true;
          if (x.type === 'MemberExpression' && x.computed && x.object?.type === 'Identifier' && x.right === undefined) {
            if (x.property?.type === 'CallExpression' && memberProp(x.property.callee) === 'readUint8' && x.property.arguments?.length === 0) {
              etEnum = x.object.name;
            }
          }
          if (x.type === 'SwitchCase') {
            const tv = strVal(x.test);
            if (tv === 'food' || tv === 'ability') {
              walk({ type: 'BlockStatement', body: x.consequent }, (c) => {
                if (c.type === 'MemberExpression' && c.computed && c.object?.type === 'Identifier' &&
                    c.property?.type === 'CallExpression' && memberProp(c.property.callee) === 'readUint8') {
                  if (tv === 'food') fEnum = c.object.name;
                  if (tv === 'ability') aEnum = c.object.name;
                }
              });
            }
          }
        });
        if (hasSw && etEnum && fEnum && aEnum) {
          entityTypeEnum = etEnum; foodEnum = fEnum; abilEnum = aEnum; break;
        }
      }
    }
  }
  if (wbClsObj) {
    const synM = wbClsObj.methods.find((m) => m.key?.name === 'synchronize');
    if (synM) {
      walk(synM.value.body, (x) => {
        if (!wqProp && x.type === 'CallExpression' && memberProp(x.callee) === 'fromPrecision' &&
            x.arguments?.length === 3 && x.arguments[2]?.value === 16 &&
            x.arguments[1]?.type === 'MemberExpression' && !x.arguments[1].computed &&
            x.arguments[1].object?.type === 'MemberExpression' && x.arguments[1].object.object?.type === 'ThisExpression' &&
            memberProp(x.arguments[1].object) === 'constructor') {
          wqProp = memberProp(x.arguments[1]);
        }
      });
    }
  }

  let camXKey = null, camYKey = null, camZKey = null;
  for (const cls of classes) {
    const synM = cls.methods.find((m) => m.key?.name === 'synchronize');
    if (!synM) continue;
    let cx = null, cy = null, cz = null;
    walk(synM.value.body, (x) => {
      if (x.type === 'CallExpression' && memberProp(x.callee) === 'fromPrecision' && x.arguments?.length === 3) {
        const a0 = x.arguments[0], a1 = x.arguments[1], a2 = x.arguments[2];
        if (a0?.type === 'MemberExpression' && !a0.computed && a0.object?.type === 'Identifier') {
          if (a2?.value === 16 && a1?.type === 'MemberExpression' && memberProp(a1.object) === 'max' && memberProp(a1.object?.object) === 'bounds') {
            if (memberProp(a1) === 'x') cx = memberProp(a0);
            else if (memberProp(a1) === 'y') cy = memberProp(a0);
          } else if (a2?.value === 8 && a1?.type === 'Literal' && a1.value === 15) {
            cz = memberProp(a0);
          }
        }
      }
    });
    if (cx && cy && cz) { camXKey = cx; camYKey = cy; camZKey = cz; break; }
  }

  let camPkt = null, lbPkt = null, createPkt = null, syncPkt = null, destroyPkt = null, destroyIdKey = null;
  let batchPkt = null, helloPkt = null, pongPkt = null, chalPkt = null, chalAnsPkt = null, chalInKey = null, chalOutKey = null;
  let pingPkt = null, viewportPkt = null, vpWKey = null, vpHKey = null, specPkt = null, leaveSpecPkt = null, screenState = null;

  walkAll((n) => {
    if (n.type !== 'CallExpression') return;
    if (n.callee?.type === 'MemberExpression' && memberProp(n.callee) === 'on' && n.callee.object?.type === 'Identifier' &&
        n.arguments?.length >= 2 && n.arguments[0]?.type === 'Literal' && typeof n.arguments[0].value === 'number') {
      const objName = n.callee.object.name;
      const pktId = n.arguments[0].value;
      const cb = n.arguments[1];
      if (objName === ucCls) {
        let hasCamSync = false, hasLbLoop = false, hasDefer = false, hasBits14 = false, destroyKey = null;
        walk(cb.body || cb, (x) => {
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'synchronize' && x.callee.object?.type === 'MemberExpression' && memberProp(x.callee.object) === gpCamera) hasCamSync = true;
          if (x.type === 'ForStatement' && x.test?.type === 'BinaryExpression' && x.test.right?.value === 10) {
            walk(x.body, (f) => { if (f.type === 'CallExpression' && memberProp(f.callee) === 'readUint32') hasLbLoop = true; });
          }
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'defer' && x.arguments?.length >= 2) {
            walk(cb.body || cb, (s) => { if (strVal(s) === 'animal') hasDefer = true; });
          }
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'readBits' && x.arguments?.[0]?.value === 14) hasBits14 = true;
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'eatenBy') {
            walk(cb.body || cb, (s) => {
              if (!destroyKey && s.type === 'CallExpression' && memberProp(s.callee) === 'get' &&
                  s.arguments?.[0]?.type === 'MemberExpression' && !s.arguments[0].computed && s.arguments[0].object?.type === 'Identifier') {
                destroyKey = memberProp(s.arguments[0]);
              }
            });
          }
        });
        if (hasCamSync) camPkt = pktId;
        if (hasLbLoop) lbPkt = pktId;
        if (hasDefer) createPkt = pktId;
        if (hasBits14) syncPkt = pktId;
        if (destroyKey) { destroyPkt = pktId; destroyIdKey = destroyKey; }
      } else if (objName === bdCls) {
        let isBatch = false, hasReadU32 = false, hasPush = false, pushObj = null, isHello = false, isPong = false, chCall = null;
        walk(cb.body || cb, (x) => {
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'readUint32') hasReadU32 = true;
          if (x.type === 'CallExpression' && memberProp(x.callee) === 'push' && x.arguments?.length === 2) {
            hasPush = true;
            if (!pushObj && x.callee.object?.type === 'Identifier') pushObj = x.callee.object.name;
          }
          if (x.type === 'MemberExpression' && memberProp(x) === 'protocolVersion') isHello = true;
          if (x.type === 'MemberExpression' && memberProp(x) === 'ping' && x.object?.type === 'Identifier') isPong = true;
          if (x.type === 'CallExpression' && x.callee?.type === 'MemberExpression' &&
              x.arguments?.length === 2 && x.arguments[0]?.type === 'Literal' && typeof x.arguments[0].value === 'number' &&
              x.arguments[1]?.type === 'ObjectExpression' && x.arguments[1].properties?.length === 1) {
            const p = x.arguments[1].properties[0];
            if (p.value?.type === 'MemberExpression' && !p.value.computed) {
              chCall = { ansPkt: x.arguments[0].value, outK: getKeyName(p), inK: memberProp(p.value) };
            }
          }
        });
        if (hasReadU32 && hasPush) isBatch = true;
        if (isBatch) {
          batchPkt = pktId;
          if (pushObj && !jdCls) jdCls = pushObj;
        }
        if (isHello) helloPkt = pktId;
        if (isPong) pongPkt = pktId;
        if (chCall) { chalPkt = pktId; chalAnsPkt = chCall.ansPkt; chalOutKey = chCall.outK; chalInKey = chCall.inK; }
      }
    }
    if (chatSyms.sendFn && n.callee?.type === 'MemberExpression' && memberProp(n.callee) === chatSyms.sendFn) {
      if (n.arguments?.length === 2 && n.arguments[0]?.type === 'Literal' && typeof n.arguments[0].value === 'number' &&
          n.arguments[1]?.type === 'ObjectExpression' && n.arguments[1].properties?.length === 2) {
        const props = n.arguments[1].properties;
        const p0 = getKeyName(props[0]), p1 = getKeyName(props[1]);
        let hasCanvW = false, hasCanvH = false;
        walk(props[0].value, (x) => { if (x.type === 'MemberExpression' && memberProp(x) === 'width' && isThisMember(x.object, 'canvas')) hasCanvW = true; });
        walk(props[1].value, (x) => { if (x.type === 'MemberExpression' && memberProp(x) === 'height' && isThisMember(x.object, 'canvas')) hasCanvH = true; });
        if (hasCanvW && hasCanvH && p0 && p1) {
          viewportPkt = n.arguments[0].value; vpWKey = p0; vpHKey = p1;
        }
      }
    }
  });

  if (dpCls && chatSyms.sendFn) {
    for (const m of dpCls.methods) {
      walk(m.value.body, (x) => {
        if (x.type === 'BinaryExpression' && x.operator === '===' && strVal(x.right) === 'open') {
          walk(m.value.body, (c) => {
            if (!pingPkt && c.type === 'CallExpression' && memberProp(c.callee) === chatSyms.sendFn &&
                c.arguments?.length === 1 && c.arguments[0]?.type === 'Literal' && typeof c.arguments[0].value === 'number') {
              pingPkt = c.arguments[0].value;
            }
          });
        }
      });
    }
  }
  walkAll((n) => {
    if (!screenState && n.type === 'AssignmentExpression' && memberProp(n.left) === 'currentScreen' && n.left.object?.type === 'Identifier') {
      screenState = n.left.object.name;
    }
    if (specPkt !== null && leaveSpecPkt !== null && screenState !== null) return false;
    if ((n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') && n.body) {
      let scr = null, pkt = null;
      walk(n.body, (x) => {
        if (x.type === 'AssignmentExpression' && memberProp(x.left) === 'currentScreen') {
          scr = strVal(x.right);
          if (!screenState && x.left.object?.type === 'Identifier') screenState = x.left.object.name;
        }
        if (chatSyms.sendFn && x.type === 'CallExpression' && memberProp(x.callee) === chatSyms.sendFn &&
            x.arguments?.length === 1 && x.arguments[0]?.type === 'Literal' && typeof x.arguments[0].value === 'number') {
          pkt = x.arguments[0].value;
        }
      });
      if (scr === 'spectating' && pkt !== null) specPkt = pkt;
      if (scr === 'menu' && pkt !== null) leaveSpecPkt = pkt;
    }
  });

  let xpGainCls = null;
  for (const cls of classes) {
    if (!cls.name || cls.superName || !cls.ctor) continue;
    const hasStaticSet = cls.props.some((p) => p.static && p.value?.type === 'NewExpression' && p.value.callee?.name === 'Set');
    if (!hasStaticSet) continue;
    let hasGold1 = false, hasGold2 = false, hasRed = false;
    walk(cls.ctor.value.body, (x) => {
      const sv = strVal(x);
      if (sv === '#c7b753') hasGold1 = true;
      else if (sv === '#fdca5b') hasGold2 = true;
      else if (sv === '#c65f59') hasRed = true;
    });
    if (hasGold1 && hasGold2 && hasRed) { xpGainCls = cls.name; break; }
  }

  return {
    game_obj: gameObj,
    entity_map_cls: entityMapCls,
    cam: camFields,
    game: {
      classes: gpClasses, settings: gpSettings, network: gpNetwork, loop: gpLoop,
      camera: gpCamera, map: gpMap, player: gpPlayer, config: gpConfig,
      playerId: gpPlayerId, setPlayer: gpSetPlayer, minimap: gpMinimap, resProp: gpResProp,
      loopRafCb,
    },
    chat: chatSyms,
    entity: {
      resDot, badge, animUpdate, holeVis, opacityGetter, divingAlphaGetter, entTick, netCls,
      speedProp, boostingProp, lowResProp, hpHeightProp, roundRectFn, p1BitesProp, p2BitesProp,
      inViewFn, hideBaseProp, fxVisFn, gfxArr, setOwnerPosFn,
      baseFields: [...baseFieldsSet].sort(),
    },
    skin: { wbCls, skinPath, speciesEnum, texLoad, hudState, fbPathFn, skinUnloadFn },
    movlock: {
      input: mlInput, movLock: mlFlag, sendPtr: mlSend, rateFn: mlRate, ptrNextAt: mlNext,
      ptrPos: mlPos, screenToWorld: mlS2W, ptrPrevX: mlPxPrev, ptrPrevY: mlPyPrev,
      lockPkt: mlLPkt, lockKey: mlLKey, ptrPkt: mlPPkt, ptrXKey: mlPxKey, ptrYKey: mlPyKey,
    },
    minimap: { prop: gpMinimap, worldToMinimap: mmWorldToMinimap, tex: mmTex },
    spec: {
      readerCls, batchFn, ucCls, bdCls, jdCls, dec1, dec2, enc, netCls: specNetCls || netCls, sendStaticFn, rawWs, subprotoFn,
      appendTicketFn, fluxV4UrlFn, fluxV4Fn, clientVerFn, platformFn, vidFn, turnstileFn,
      entityTypeEnum, foodEnum, abilEnum, wqProp,
      camPkt, camXKey, camYKey, camZKey, lbPkt, createPkt, syncPkt, destroyPkt, destroyIdKey,
      batchPkt, helloPkt, pingPkt, pongPkt, chalPkt, chalAnsPkt, chalInKey, chalOutKey,
      viewportPkt, vpWKey, vpHKey, specPkt, leaveSpecPkt, screenState, xpGainCls,
    },
  };
}

const files = process.argv.slice(2);
const programs = [];
for (let i = 0; i < files.length; i++) {
  const fp = files[i];
  try {
    const raw = fs.readFileSync(fp, 'utf8');
    const mIdx = raw.lastIndexOf('/* __XENO_MOD_START__ */');
    const ast = parseJS(mIdx >= 0 ? raw.slice(0, mIdx) : raw);
    programs.push(ast);
  } catch (err) {
    if (i === 0) throw err;
  }
}
process.stdout.write(JSON.stringify(detectSymbolsAST(programs)));

