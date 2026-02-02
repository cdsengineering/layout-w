(function () {
  const badge = document.getElementById('countBadge');
  if (badge) {
    badge.remove();
  }

  let data = null;
  try {
    const raw = document.getElementById('appbuilder-data');
    const encoded = raw ? raw.textContent : '';
    const binary = atob(encoded || '');
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder('utf-8').decode(bytes);
    data = JSON.parse(json);
  } catch (err) {
    data = {
      widgets: [],
      triggersByObject: {},
      procedures: [],
      procedureLineByName: {},
      proceduresByWidget: {},
      enableUIWidgets: [],
      rowMatches: 0,
      contentLength: 0,
      lineCount: 0,
      atRowCount: 0,
      filePath: ''
    };
  }

  let vscodeApi = null;
  try {
    vscodeApi = acquireVsCodeApi();
  } catch (_err) {
    vscodeApi = null;
  }

  const widgetCount = Array.isArray(data.widgets) ? data.widgets.length : 0;
  const rowCount = typeof data.rowMatches === 'number' ? data.rowMatches : 0;
  const len = typeof data.contentLength === 'number' ? data.contentLength : 0;
  const lineCount = typeof data.lineCount === 'number' ? data.lineCount : 0;
  const atRowCount = typeof data.atRowCount === 'number' ? data.atRowCount : 0;
  const container = document.querySelector('.container');
  const header = document.querySelector('header');
  const widgetSearch = document.getElementById('widgetSearch');
  let searchQuery = '';

  function resizeLayout() {
    if (!container || !header) return;
    const headerH = header.getBoundingClientRect().height;
    const h = Math.max(200, window.innerHeight - headerH);
    container.style.height = h + 'px';
  }

  window.addEventListener('resize', resizeLayout);
  resizeLayout();

  if (widgetSearch) {
    widgetSearch.addEventListener('input', () => {
      searchQuery = widgetSearch.value.trim().toLowerCase();
      renderWidgets(1);
      renderList();
      if (selectedName) {
        selectWidgetByName(selectedName);
      }
    });
  }

  function safeColor(value, fallback) {
    if (!value) return fallback;
    const trimmed = String(value).trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  const colors = {
    BUTTON: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--btn'), '#e11d48'),
    FIELD: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--field'), '#0ea5e9'),
    BROWSE: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--browse'), '#7c3aed'),
    RECTANGLE: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--rect'), '#334155'),
    FRAME: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--frame'), '#111827'),
    WIDGET: safeColor(getComputedStyle(document.documentElement).getPropertyValue('--widget'), '#64748b'),
    IMAGE: '#d17f3f',
    'COMBO-BOX': '#2f855a',
    'RADIO-SET': '#8b5cf6',
    'SELECTION-LIST': '#b45309',
    EDITOR: '#0f766e',
    SLIDER: '#c2410c',
    'TOGGLE-BOX': '#475569',
    TEXT: '#3b82f6'
  };

  const canvas = document.getElementById('canvas');
  const grid = document.getElementById('grid');
  const viewToggle = document.getElementById('viewToggle');
  const listView = document.getElementById('listView');
  document.body.classList.remove('view-list');
  if (canvas) {
    canvas.style.position = 'relative';
    canvas.style.display = 'block';
    canvas.style.borderRadius = '0';
    canvas.style.fontFamily = 'Arial, sans-serif';
    canvas.style.fontSize = '9pt';
  }
  if (grid) {
    grid.style.position = 'absolute';
    grid.style.inset = '8px';
    grid.style.opacity = '0.3';
    grid.style.pointerEvents = 'none';
    grid.style.display = 'block';
  }
  if (listView) {
    listView.style.display = 'none';
  }

  const selectionTitle = document.getElementById('selectionTitle');
  const selectionType = document.getElementById('selectionType');
  const selectionLabel = document.getElementById('selectionLabel');
  const selectionSize = document.getElementById('selectionSize');
  const selectionTriggers = document.getElementById('selectionTriggers');
  const selectionProcedures = document.getElementById('selectionProcedures');
  const closeDetailBtn = document.getElementById('closeDetailBtn');
  const onlyVisibleToggle = document.getElementById('onlyVisibleToggle');

  let selectedEl = null;
  let selectedName = null;

  function getCharMetrics() {
    if (!canvas) {
      return { w: 8, h: 16 };
    }
    const style = getComputedStyle(canvas);
    const font = style.font || (style.fontSize + ' ' + style.fontFamily);
    const probe = document.createElement('canvas');
    const ctx = probe.getContext('2d');
    if (!ctx) {
      return { w: 8, h: 16 };
    }
    ctx.font = font;
    const metrics = ctx.measureText('P');
    const w = metrics.width || 8;
    const h =
      (metrics.actualBoundingBoxAscent || 0) +
        (metrics.actualBoundingBoxDescent || 0) ||
      parseFloat(style.fontSize || '16') ||
      16;
    return { w, h };
  }

  function getFilteredWidgets() {
    if (!onlyVisibleToggle || !onlyVisibleToggle.checked) {
      return data.widgets;
    }
    const allowed = new Set(data.enableUIWidgets || []);
    return data.widgets.filter((w) => allowed.has(w.name));
  }

  function renderWidgets(scale) {
    if (!canvas) return;
    canvas.querySelectorAll('.widget').forEach((node) => node.remove());
    canvas.textContent = '';

    const metrics = getCharMetrics();
    const colWidth = metrics.w * scale;
    const rowHeight = metrics.h * scale * 4;
    // no-op

    let maxX = 0;
    let maxY = 0;
    const enableSet = new Set(data.enableUIWidgets || []);
    const enforceEnableFilter = !!(onlyVisibleToggle && onlyVisibleToggle.checked && enableSet.size > 0);

    const ordered = getFilteredWidgets().slice().sort((a, b) => {
      const aLayer = (a.type === 'RECTANGLE' || a.type === 'FRAME') ? 0 : 1;
      const bLayer = (b.type === 'RECTANGLE' || b.type === 'FRAME') ? 0 : 1;
      if (aLayer !== bLayer) return aLayer - bLayer;
      if (a.row !== b.row) return a.row - b.row;
      if (a.col !== b.col) return a.col - b.col;
      return a.name.localeCompare(b.name);
    });

    function stripTranslationCode(value) {
      if (!value) return '';
      return String(value).replace(/^\u00A7\d+\u00A7\s+/, '');
    }

    function normalizeColumn(col) {
      if (!col) return { label: '', raw: '' };
      if (typeof col === 'string') {
        return { name: '', label: col, raw: col };
      }
      return {
        name: col.name || '',
        label: col.label || '',
        raw: col.raw || col.label || '',
      };
    }

    function selectBrowseColumn(browseEl, widget, column, index, total) {
      selectWidget(browseEl, widget);
      if (selectionTitle) selectionTitle.textContent = column.name || 'Browse Column';
      if (selectionType) selectionType.textContent = 'BROWSE COLUMN';
      if (selectionLabel) selectionLabel.textContent = column.label || column.raw || '';
      if (selectionSize) selectionSize.textContent = 'Column ' + (index + 1) + ' / ' + total;
      const colName = column.name || '';
      const colTriggers = colName && data.triggersByObject ? data.triggersByObject[colName] : null;
      if (selectionTriggers) {
        if (colTriggers && colTriggers.length > 0) {
          selectionTriggers.textContent = '';
          colTriggers.forEach((triggerInfo) => {
            const pill = document.createElement('span');
            pill.className = 'pill';
            pill.textContent = triggerInfo.event || triggerInfo;
            pill.style.cursor = 'pointer';
            if (vscodeApi && triggerInfo && typeof triggerInfo.line === 'number') {
              pill.addEventListener('click', (event) => {
                event.stopPropagation();
                vscodeApi.postMessage({ type: 'reveal', line: triggerInfo.line });
              });
            }
            selectionTriggers.appendChild(pill);
          });
        } else {
          selectionTriggers.textContent = 'None found';
        }
      }
      const colProcs =
        colName && data.proceduresByWidget ? data.proceduresByWidget[colName] : null;
      if (selectionProcedures) {
        if (colProcs && colProcs.length > 0) {
          selectionProcedures.textContent = '';
          colProcs.forEach((proc) => {
            const pill = document.createElement('span');
            pill.className = 'pill';
            pill.textContent = proc;
            pill.style.cursor = 'pointer';
            if (vscodeApi && data.procedureLineByName && data.procedureLineByName[proc]) {
              pill.addEventListener('click', (event) => {
                event.stopPropagation();
                vscodeApi.postMessage({
                  type: 'reveal',
                  line: data.procedureLineByName[proc]
                });
              });
            }
            selectionProcedures.appendChild(pill);
          });
        } else {
          selectionProcedures.textContent = 'None';
        }
      }
    }

    ordered.forEach((widget) => {
      if (enforceEnableFilter && !enableSet.has(widget.name)) {
        return;
      }
      const el = document.createElement('div');
      el.className = 'widget';
      el.dataset.name = widget.name;
      el.dataset.type = widget.type;

      const width = Math.max(widget.width * colWidth, 18);
      const height = Math.max(widget.height * rowHeight, 16);

      const left = widget.col * colWidth;
      const top = widget.row * rowHeight;

      el.style.left = left + 'px';
      el.style.top = top + 'px';
      el.style.width = width + 'px';
      el.style.height = height + 'px';
      el.style.position = 'absolute';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.fontSize = '11px';
      el.style.color = '#111827';
      el.style.borderRadius = '0';
      el.style.padding = '2px 4px';
      el.style.border = '1px solid rgba(0,0,0,0.35)';
      el.style.background = colors[widget.type] || colors.WIDGET;
      const isBackground = (widget.type === 'RECTANGLE' || widget.type === 'FRAME');
      el.style.zIndex = isBackground ? '1' : '2';
      if (searchQuery) {
        const isMatch = widget.name.toLowerCase().includes(searchQuery);
        el.style.opacity = isMatch ? '1' : '0.3';
      } else {
        el.style.opacity = '1';
      }
      if (isBackground) {
        el.classList.add('bg');
      }
      el.textContent = widget.name;

      let labelText = '';
      if (widget && widget.type === 'FIELD') {
        const rawLabel = normalizeLabel(widget.label);
        if (rawLabel) {
          labelText = String(rawLabel).replace(/^\u00A7\d+\u00A7\s+/, '');
        }
      }
      if (labelText) {
        const labelEl = document.createElement('div');
        labelEl.className = 'field-label';
        const labelWidth = Math.min(
          colWidth * 12,
          Math.max(colWidth * 4, labelText.length * metrics.w * 0.9)
        );
        labelEl.style.position = 'absolute';
        labelEl.style.left = (left - labelWidth - 6) + 'px';
        labelEl.style.top = top + 'px';
        labelEl.style.width = labelWidth + 'px';
        labelEl.style.height = height + 'px';
        labelEl.style.display = 'flex';
        labelEl.style.alignItems = 'center';
        labelEl.style.justifyContent = 'flex-end';
        labelEl.style.fontSize = '10px';
        labelEl.style.color = '#111827';
        labelEl.style.opacity = '0.8';
        labelEl.style.zIndex = '3';
        labelEl.style.pointerEvents = 'none';
        labelEl.style.whiteSpace = 'nowrap';
        labelEl.style.overflow = 'hidden';
        labelEl.style.textOverflow = 'ellipsis';
        labelEl.textContent = labelText;
        canvas.appendChild(labelEl);
      }

      if (widget && widget.type === 'BROWSE' && Array.isArray(widget.columns) && widget.columns.length > 0) {
        el.style.overflow = 'hidden';
        const cols = widget.columns.map(normalizeColumn);
        const colCount = cols.length;
        const colWidth = width / colCount;
        const headerHeight = Math.min(16, Math.max(12, height * 0.25));

        for (let i = 0; i < colCount; i += 1) {
          const col = cols[i];
          const leftPx = Math.round(i * colWidth);
          const wPx = Math.max(1, Math.round(colWidth));

          const colRect = document.createElement('div');
          colRect.className = 'browse-column';
          colRect.style.position = 'absolute';
          colRect.style.left = leftPx + 'px';
          colRect.style.top = '0';
          colRect.style.width = wPx + 'px';
          colRect.style.height = height + 'px';
          colRect.style.borderLeft = '1px solid rgba(0,0,0,0.18)';
          colRect.style.borderTop = '1px solid rgba(0,0,0,0.18)';
          colRect.style.borderBottom = '1px solid rgba(0,0,0,0.18)';
          if (i === colCount - 1) {
            colRect.style.borderRight = '1px solid rgba(0,0,0,0.18)';
          }
          colRect.style.pointerEvents = 'none';
          el.appendChild(colRect);

          const header = document.createElement('div');
          header.className = 'browse-column-header';
          header.style.position = 'absolute';
          header.style.left = leftPx + 'px';
          header.style.top = '0';
          header.style.width = wPx + 'px';
          header.style.height = headerHeight + 'px';
          header.style.display = 'flex';
          header.style.alignItems = 'center';
          header.style.justifyContent = 'center';
          header.style.fontSize = '9px';
          header.style.color = '#111827';
          header.style.background = 'rgba(255,255,255,0.85)';
          header.style.borderBottom = '1px solid rgba(0,0,0,0.25)';
          header.style.pointerEvents = 'auto';
          header.style.whiteSpace = 'nowrap';
          header.style.overflow = 'hidden';
          header.style.textOverflow = 'ellipsis';
          header.style.padding = '0 2px';
          header.textContent = stripTranslationCode(col.label || col.raw || '');
          header.addEventListener('click', (event) => {
            event.stopPropagation();
            selectBrowseColumn(el, widget, col, i, colCount);
          });
          el.appendChild(header);
        }
      }

      el.addEventListener('click', () => {
        selectWidget(el, widget);
        if (vscodeApi && widget.line) {
          vscodeApi.postMessage({ type: 'reveal', line: widget.line });
        }
      });

      canvas.appendChild(el);

      maxX = Math.max(maxX, left + width + 16);
      maxY = Math.max(maxY, top + height + 16);
    });

    if (canvas) {
      const targetWidth = Math.max(maxX + 16, 480);
      const targetHeight = Math.max(maxY + 16, 360);
      canvas.style.minWidth = targetWidth + 'px';
      canvas.style.minHeight = targetHeight + 'px';
      canvas.style.width = targetWidth + 'px';
      canvas.style.height = targetHeight + 'px';
    }
    if (grid) {
      grid.style.backgroundSize = colWidth + 'px ' + rowHeight + 'px';
    }
  }

  function renderList() {
    if (!listView) return;
    listView.innerHTML = '';
    const groups = [
      { label: 'Buttons', type: 'BUTTON', icon: 'Btn' },
      { label: 'Frames', type: 'FRAME', icon: 'Frm' },
      { label: 'Browses', type: 'BROWSE', icon: 'Brw' },
      { label: 'Fields', type: 'FIELD', icon: 'Fld' }
    ];

    const enableSet = new Set(data.enableUIWidgets || []);
    const enforceEnableFilter = !!(onlyVisibleToggle && onlyVisibleToggle.checked && enableSet.size > 0);
    const filtered = getFilteredWidgets().filter((w) => {
      if (!searchQuery) return true;
      return w.name.toLowerCase().includes(searchQuery);
    }).filter((w) => {
      if (!enforceEnableFilter) return true;
      return enableSet.has(w.name);
    });
    let rendered = 0;
    groups.forEach((group) => {
      const items = filtered.filter((w) => w.type === group.type);
      if (items.length === 0) {
        return;
      }
      rendered += items.length;
      const section = document.createElement('div');
      section.className = 'list-group';
      const title = document.createElement('h3');
      title.textContent = group.label + ' (' + items.length + ')';
      section.appendChild(title);

      items.forEach((widget) => {
        const row = document.createElement('div');
        row.className = 'list-item';
        if (selectedName === widget.name) {
          row.classList.add('selected');
        }
        const icon = document.createElement('span');
        icon.className = 'icon-pill';
        icon.style.background = colors[widget.type] || colors.WIDGET;
        icon.textContent = group.icon;
        const name = document.createElement('div');
        name.textContent = widget.name;

        row.appendChild(icon);
        row.appendChild(name);
        row.addEventListener('click', () => {
          selectedName = widget.name;
          selectWidgetByName(widget.name);
          renderList();
        });
        section.appendChild(row);
      });

      listView.appendChild(section);
    });

    if (rendered === 0) {
      const empty = document.createElement('div');
      empty.className = 'meta';
      empty.textContent = 'No items found for Buttons/Frames/Browses/Fields.';
      listView.appendChild(empty);
    }
  }

  function selectWidgetByName(name) {
    const widget = data.widgets.find((w) => w.name === name);
    if (!widget) return;
    const element = canvas
      ? Array.from(canvas.querySelectorAll('.widget')).find((node) => node.dataset.name === name)
      : null;
    if (element) {
      selectWidget(element, widget);
    } else if (selectionTitle && selectionType && selectionTriggers) {
      selectionTitle.textContent = widget.name;
      selectionType.textContent = widget.type === 'FIELD' ? 'FILL-IN' : widget.type;
      if (selectionLabel) {
        selectionLabel.textContent = normalizeLabel(widget.label) || '-';
      }
      if (selectionSize) {
        selectionSize.textContent = 'W ' + widget.width + ' x H ' + widget.height;
      }
    if (selectionProcedures) {
      const procs = data.proceduresByWidget && data.proceduresByWidget[widget.name]
        ? data.proceduresByWidget[widget.name]
        : [];
      if (procs.length === 0) {
        selectionProcedures.textContent = 'None';
      } else {
        selectionProcedures.textContent = '';
        procs.forEach((proc) => {
          const pill = document.createElement('span');
          pill.className = 'pill';
          pill.textContent = proc;
          pill.style.cursor = 'pointer';
          if (vscodeApi && data.procedureLineByName && data.procedureLineByName[proc]) {
            pill.addEventListener('click', (event) => {
              event.stopPropagation();
              vscodeApi.postMessage({
                type: 'reveal',
                line: data.procedureLineByName[proc]
              });
            });
          }
          pill.style.cursor = 'pointer';
          pill.addEventListener('click', () => {
            const line = data.procedureLineByName ? data.procedureLineByName[proc] : null;
            if (vscodeApi && line) {
              vscodeApi.postMessage({ type: 'reveal', line });
            }
          });
          selectionProcedures.appendChild(pill);
        });
      }
    }
      const triggers = data.triggersByObject && data.triggersByObject[widget.name]
        ? data.triggersByObject[widget.name]
        : [];
      if (triggers.length === 0) {
        selectionTriggers.textContent = 'None found';
      } else {
        selectionTriggers.textContent = '';
        triggers.forEach((triggerInfo) => {
          const pill = document.createElement('span');
          pill.className = 'pill';
          pill.textContent = triggerInfo.event || triggerInfo;
          pill.style.cursor = 'pointer';
          if (vscodeApi && triggerInfo && typeof triggerInfo.line === 'number') {
            pill.addEventListener('click', (event) => {
              event.stopPropagation();
              vscodeApi.postMessage({ type: 'reveal', line: triggerInfo.line });
            });
          }
          pill.style.cursor = 'pointer';
          pill.addEventListener('click', () => {
            const line = triggerInfo.line || null;
            if (vscodeApi && line) {
              vscodeApi.postMessage({ type: 'reveal', line });
            }
          });
          selectionTriggers.appendChild(pill);
        });
      }
      document.body.classList.remove('no-selection');
    }
  }

  function selectWidget(el, widget) {
    if (selectedEl) {
      selectedEl.classList.remove('selected');
    }
    selectedEl = el;
    selectedEl.classList.add('selected');
    selectedName = widget.name;
    document.body.classList.remove('no-selection');

    if (selectionTitle) selectionTitle.textContent = widget.name;
    if (selectionType) selectionType.textContent = widget.type === 'FIELD' ? 'FILL-IN' : widget.type;
    if (selectionLabel) {
      selectionLabel.textContent = normalizeLabel(widget.label) || '-';
    }
    if (selectionSize) {
      selectionSize.textContent = 'W ' + widget.width + ' x H ' + widget.height;
    }
      if (selectionProcedures) {
        const procs = data.proceduresByWidget && data.proceduresByWidget[widget.name]
          ? data.proceduresByWidget[widget.name]
          : [];
        if (procs.length === 0) {
          selectionProcedures.textContent = 'None';
        } else {
          selectionProcedures.textContent = '';
          procs.forEach((proc) => {
            const pill = document.createElement('span');
          pill.className = 'pill';
          pill.textContent = proc;
          pill.style.cursor = 'pointer';
          if (vscodeApi && data.procedureLineByName && data.procedureLineByName[proc]) {
            pill.addEventListener('click', (event) => {
              event.stopPropagation();
              vscodeApi.postMessage({
                type: 'reveal',
                line: data.procedureLineByName[proc]
              });
            });
          }
            pill.style.cursor = 'pointer';
            pill.addEventListener('click', () => {
              const line = data.procedureLineByName ? data.procedureLineByName[proc] : null;
              if (vscodeApi && line) {
                vscodeApi.postMessage({ type: 'reveal', line });
              }
            });
            selectionProcedures.appendChild(pill);
          });
        }
      }

    const triggers = data.triggersByObject && data.triggersByObject[widget.name]
      ? data.triggersByObject[widget.name]
      : [];
    if (selectionTriggers) {
      if (triggers.length === 0) {
        selectionTriggers.textContent = 'None found';
      } else {
        selectionTriggers.textContent = '';
        triggers.forEach((triggerInfo) => {
          const pill = document.createElement('span');
          pill.className = 'pill';
          pill.textContent = triggerInfo.event || triggerInfo;
          pill.style.cursor = 'pointer';
          if (vscodeApi && triggerInfo && typeof triggerInfo.line === 'number') {
            pill.addEventListener('click', (event) => {
              event.stopPropagation();
              vscodeApi.postMessage({ type: 'reveal', line: triggerInfo.line });
            });
          }
          pill.style.cursor = 'pointer';
          pill.addEventListener('click', () => {
            const line = triggerInfo.line || null;
            if (vscodeApi && line) {
              vscodeApi.postMessage({ type: 'reveal', line });
            }
          });
          selectionTriggers.appendChild(pill);
        });
      }
    }
  }

  function closeDetails() {
    if (selectedEl) {
      selectedEl.classList.remove('selected');
      selectedEl = null;
    }
    selectedName = null;
    if (selectionTitle) selectionTitle.textContent = '';
    if (selectionType) selectionType.textContent = '-';
    if (selectionLabel) selectionLabel.textContent = '-';
    if (selectionSize) selectionSize.textContent = '-';
    if (selectionTriggers) selectionTriggers.textContent = 'None';
    if (selectionProcedures) selectionProcedures.textContent = 'None';
    document.body.classList.add('no-selection');
  }

  if (closeDetailBtn) {
    closeDetailBtn.addEventListener('click', closeDetails);
  }

  if (viewToggle && canvas && grid && listView) {
    const applyToggle = () => {
      if (viewToggle.checked) {
        document.body.classList.remove('view-list');
        canvas.style.display = 'block';
        grid.style.display = 'block';
        listView.style.display = 'none';
      } else {
        document.body.classList.add('view-list');
        canvas.style.display = 'none';
        grid.style.display = 'none';
        listView.style.display = 'block';
        renderList();
      }
    };
    viewToggle.addEventListener('change', applyToggle);
    applyToggle();
  }

  if (onlyVisibleToggle) {
    onlyVisibleToggle.addEventListener('change', () => {
      renderWidgets(1);
      renderList();
    });
  }

  renderWidgets(1);
  renderList();
})();
  function normalizeLabel(value) {
    if (!value) return value;
    return String(value).replace(/Ãµ/g, '§');
  }
