type TextPosition = { line: number; character: number };
type PreviewMessage = { name: string; text: string; position?: TextPosition };

declare function acquireVsCodeApi(): {
  postMessage(message: string): void;
  getState(): number | undefined;
  setState(page: number): void;
};

const host = acquireVsCodeApi();
const book = document.querySelector("article")!;
const paper = document.querySelector("section")!;
const previousButton = document.querySelector<HTMLButtonElement>("#previous")!;
const nextButton = document.querySelector<HTMLButtonElement>("#next")!;
const currentLabel = document.querySelector("#current")!;
const totalLabel = document.querySelector("#total")!;
const bookName = document.querySelector("#name")!;

let lines: string[] = [];
let page = host.getState() ?? 0;
let pageCount = 0;
let pageStep = 0;
let focusPosition: TextPosition | undefined;

function updateText(text: string) {
  const updated = text.split(/\r\n?|\n/);
  let first = 0;
  while (first < updated.length && updated[first] === lines[first]) first++;

  let end = lines.length;
  let newEnd = updated.length;
  while (end > first && newEnd > first && lines[end - 1] === updated[newEnd - 1]) {
    end--;
    newEnd--;
  }

  const changed = document.createRange();
  changed.setStart(book, first);
  changed.setEnd(book, end);
  changed.deleteContents();
  const fragment = document.createDocumentFragment();
  for (let i = first; i < newEnd; i++) {
    const paragraph = document.createElement("p");
    paragraph.textContent = updated[i];
    paragraph.classList.toggle("indented", /^\s/u.test(updated[i]));
    fragment.append(paragraph);
  }
  book.insertBefore(fragment, book.children.item(first));
  lines = updated;
}

function pageFor(position: TextPosition) {
  const paragraph = book.children.item(position.line);
  if (!paragraph) return page;
  let rect = paragraph.getClientRects()[0];
  if (paragraph.firstChild) {
    const range = document.createRange();
    range.setStart(paragraph.firstChild, Math.min(position.character, lines[position.line].length));
    range.collapse(true);
    rect = range.getClientRects()[0] ?? rect;
  }
  if (!rect) return page;
  return Math.floor((rect.left - book.getBoundingClientRect().left) / pageStep);
}

function showPage(index: number) {
  page = Math.max(0, Math.min(index, pageCount - 1));
  book.style.transform = "translateX(" + (-page * pageStep) + "px)";
  currentLabel.textContent = String(page + 1);
  totalLabel.textContent = String(pageCount);
  previousButton.disabled = page === 0;
  nextButton.disabled = page === pageCount - 1;
  host.setState(page);
}

function paginate() {
  if (!lines.length || !paper.clientWidth || !paper.clientHeight) return;
  const gap = parseFloat(getComputedStyle(book).columnGap);
  pageStep = book.getBoundingClientRect().width + gap;
  pageCount = Math.max(1, Math.round((book.scrollWidth + gap) / pageStep));
  showPage(focusPosition ? pageFor(focusPosition) : page);
}

function turnPage(delta: number) {
  if (page + delta < 0 || page + delta >= pageCount) return;
  showPage(page + delta);
  const bounds = paper.getBoundingClientRect();
  const range = document.caretRangeFromPoint(bounds.left + 4, bounds.top + 12);
  const paragraph = range?.startContainer.parentElement;
  focusPosition = range && paragraph?.parentElement === book
    ? { line: Array.prototype.indexOf.call(book.children, paragraph), character: range.startOffset }
    : undefined;
}

previousButton.addEventListener("click", () => turnPage(-1));
nextButton.addEventListener("click", () => turnPage(1));

let lastWheelTime = -Infinity;
let lastWheelDirection = 0;

document.addEventListener("wheel", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  event.preventDefault();

  const direction = Math.sign(event.deltaY);
  const sameScroll = direction === lastWheelDirection && event.timeStamp - lastWheelTime < 120;
  lastWheelTime = event.timeStamp;
  lastWheelDirection = direction;
  if (!sameScroll) turnPage(direction);
}, { passive: false });

document.addEventListener("keydown", event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "ArrowLeft" || event.key === "PageUp") {
    turnPage(-1);
  } else if (event.key === "ArrowRight" || event.key === "PageDown") {
    turnPage(1);
  } else {
    return;
  }
  event.preventDefault();
});

window.addEventListener("message", (event: MessageEvent<PreviewMessage>) => {
  const { name, text, position } = event.data;
  bookName.textContent = name.replace(/\.(md|txt)$/i, "");
  focusPosition = position;
  updateText(text);
  paginate();
});

new ResizeObserver(paginate).observe(paper);
host.postMessage("ready");
