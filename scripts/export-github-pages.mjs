import { spawn } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = path.resolve(projectRoot, "github-pages-dist");
const clientDir = path.resolve(projectRoot, "dist", "client");
const basePath = "";
const siteUrl = "https://www.kimdaae.com";
const localUrl = "http://127.0.0.1:4317/";
const reviewDataSource = await readFile(path.join(projectRoot, "app", "blog-reviews.generated.ts"), "utf8");
const reviewDataJson = reviewDataSource.match(/export const blogReviews: BlogReview\[\] = ([\s\S]*);\s*$/)?.[1];

if (!reviewDataJson) {
  throw new Error("Unable to read generated blog review data.");
}

const reviewsPayload = JSON.stringify(JSON.parse(reviewDataJson))
  .replaceAll("<", "\\u003c")
  .replaceAll(">", "\\u003e")
  .replaceAll("&", "\\u0026");

if (!outputDir.startsWith(`${projectRoot}${path.sep}`)) {
  throw new Error("GitHub Pages output must stay inside the project directory.");
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(localUrl);
      if (response.ok) return response;
    } catch {
      // The production preview is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out while waiting for the production preview.");
}

async function rewriteCssAssets(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(entries.map(async (entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await rewriteCssAssets(target);
      return;
    }
    if (!entry.name.endsWith(".css")) return;
    const css = await readFile(target, "utf8");
    const rewritten = css.replace(/url\((['"]?)\/(?!\/)/g, `url($1${basePath}/`);
    await writeFile(target, rewritten, "utf8");
  }));
}

const server = spawn(
  process.execPath,
  [path.join(projectRoot, "node_modules", "vinext", "dist", "cli.js"), "start", "--port", "4317"],
  {
    cwd: projectRoot,
    env: { ...process.env, WRANGLER_LOG_PATH: ".wrangler/wrangler.log" },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let serverError = "";
server.stderr.on("data", (chunk) => { serverError += chunk.toString(); });

try {
  const response = await waitForServer();
  let html = await response.text();

  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });
  await cp(clientDir, outputDir, { recursive: true });

  html = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi, "")
    .replaceAll("https://dearly-wedding.yihyeon-papa.chatgpt.site", siteUrl)
    .replace(/(href|src|content)="\/(?!\/)/g, `$1="${basePath}/`)
    .replace(
      "</body>",
      `<script>
        (() => {
          const menuTrigger = document.querySelector(".mobile-menu-trigger");
          const mobileMenu = document.getElementById("mobile-menu");
          if (menuTrigger && mobileMenu) {
            menuTrigger.addEventListener("click", () => {
              mobileMenu.showModal();
              menuTrigger.setAttribute("aria-expanded", "true");
            });
            mobileMenu.addEventListener("close", () => {
              menuTrigger.setAttribute("aria-expanded", "false");
            });
            mobileMenu.querySelector("button").addEventListener("click", () => mobileMenu.close());
            mobileMenu.addEventListener("click", (event) => {
              if (event.target !== mobileMenu) return;
              const { left, right, top, bottom } = mobileMenu.getBoundingClientRect();
              if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
                mobileMenu.close();
              }
            });
            mobileMenu.querySelectorAll("nav a").forEach((link) => {
              link.addEventListener("click", (event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                mobileMenu.close();
                document.getElementById(link.hash.slice(1))?.focus({ preventScroll: true });
              });
            });
            window.matchMedia("(max-width: 1050px)").addEventListener("change", (event) => {
              if (!event.matches) mobileMenu.close();
            });
          }

          const reviews = ${reviewsPayload};
          const reviewsPerPage = 3;
          const totalReviewPages = Math.ceil(reviews.length / reviewsPerPage);
          let reviewPage = 1;
          const reviewList = document.querySelector(".review-list");
          const pagination = document.querySelector(".review-pagination");

          const makeElement = (tag, className, text) => {
            const element = document.createElement(tag);
            if (className) element.className = className;
            if (text !== undefined) element.textContent = text;
            return element;
          };

          const setupFactCounters = () => {
            const factGrid = document.querySelector(".fact-grid");
            const counters = Array.from(document.querySelectorAll(".fact-counter[data-count-target]"));
            if (!factGrid || !counters.length) return;

            const numberFormatter = new Intl.NumberFormat("ko-KR");
            const formatCounter = (counter, value) => {
              if (counter.dataset.countFormat === "ratio") return value + ":" + value;
              return numberFormatter.format(value) + (counter.dataset.countSuffix || "");
            };
            const showFinalValues = () => {
              counters.forEach((counter) => {
                counter.textContent = formatCounter(counter, Number(counter.dataset.countTarget));
              });
            };

            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
              showFinalValues();
              return;
            }

            counters.forEach((counter) => {
              counter.textContent = formatCounter(counter, 0);
            });

            let hasStarted = false;
            const startCounting = () => {
              if (hasStarted) return;
              hasStarted = true;

              counters.forEach((counter, index) => {
                const target = Number(counter.dataset.countTarget);
                window.setTimeout(() => {
                  const startedAt = performance.now();
                  const duration = 1350;
                  const update = (now) => {
                    const progress = Math.min((now - startedAt) / duration, 1);
                    const eased = 1 - Math.pow(1 - progress, 3);
                    counter.textContent = formatCounter(counter, Math.round(target * eased));
                    if (progress < 1) window.requestAnimationFrame(update);
                    else counter.textContent = formatCounter(counter, target);
                  };
                  window.requestAnimationFrame(update);
                }, index * 110);
              });
            };

            const observer = new IntersectionObserver((entries) => {
              if (entries.some((entry) => entry.isIntersecting)) {
                startCounting();
                observer.disconnect();
              }
            }, { threshold: 0.35 });
            observer.observe(factGrid);
          };

          setupFactCounters();

          const getNaverEmbedUrl = (href) => {
            try {
              const url = new URL(href);
              const parts = url.pathname.split("/").filter(Boolean);
              if (parts.length < 2) return href;
              return "https://m.blog.naver.com/PostView.naver?blogId=" + encodeURIComponent(parts[0]) + "&logNo=" + encodeURIComponent(parts[1]);
            } catch {
              return href;
            }
          };

          const getInstagramEmbedUrl = (href) => {
            try {
              const url = new URL(href);
              const pathname = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
              return url.origin + pathname + "embed/";
            } catch {
              return href;
            }
          };

          const openReviewModal = (initialIndex) => {
            let currentIndex = initialIndex;
            const previousOverflow = document.body.style.overflow;
            const backdrop = makeElement("div", "review-modal-backdrop");
            const panel = makeElement("article", "review-modal-panel");
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-modal", "true");
            panel.setAttribute("aria-labelledby", "review-modal-title");

            const closeButton = makeElement("button", "review-modal-close", "×");
            closeButton.type = "button";
            closeButton.setAttribute("aria-label", "후기 상세 닫기");

            const header = makeElement("header", "review-modal-header");
            const meta = makeElement("p", "blog-meta");
            const metaCategory = makeElement("span");
            const metaDate = document.createTextNode("");
            meta.append(metaCategory, metaDate);
            const title = makeElement("h2");
            title.id = "review-modal-title";
            header.append(meta, title);

            const frameWrap = makeElement("div", "review-modal-frame-wrap");
            const frame = makeElement("iframe", "review-modal-frame");
            frame.loading = "lazy";
            frameWrap.append(frame);

            const footer = makeElement("footer", "review-modal-footer");

            const navigation = makeElement("nav", "review-modal-navigation");
            navigation.setAttribute("aria-label", "후기 상세 이동");
            const previousButton = makeElement("button", "", "← 이전 후기");
            previousButton.type = "button";
            const reviewCount = makeElement("b");
            const nextButton = makeElement("button", "", "다음 후기 →");
            nextButton.type = "button";
            navigation.append(previousButton, reviewCount, nextButton);

            const source = makeElement("div", "review-modal-source");
            const sourceNote = makeElement("small", "", "팝업 안에서 본문을 스크롤해 읽을 수 있습니다.");
            const originalLink = makeElement("a", "review-original-link");
            originalLink.target = "_blank";
            originalLink.rel = "noreferrer";
            originalLink.append(document.createTextNode("원문 확인"), makeElement("span", "", "↗"));
            source.append(sourceNote, originalLink);
            footer.append(navigation, source);

            const updateContent = () => {
              const review = reviews[currentIndex];
              metaCategory.textContent = review.category;
              metaDate.nodeValue = review.date;
              title.textContent = review.title;
              frame.src = getNaverEmbedUrl(review.href);
              frame.title = review.title + " 후기 본문";
              reviewCount.textContent = (currentIndex + 1) + " / " + reviews.length;
              originalLink.href = review.href;
            };
            const moveReview = (offset) => {
              currentIndex = (currentIndex + offset + reviews.length) % reviews.length;
              updateContent();
            };

            const close = () => {
              window.removeEventListener("keydown", closeWithEscape);
              document.body.style.overflow = previousOverflow;
              backdrop.remove();
            };
            const closeWithEscape = (event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowLeft") moveReview(-1);
              if (event.key === "ArrowRight") moveReview(1);
            };
            closeButton.addEventListener("click", close);
            previousButton.addEventListener("click", () => moveReview(-1));
            nextButton.addEventListener("click", () => moveReview(1));
            backdrop.addEventListener("mousedown", (event) => {
              if (event.target === backdrop) close();
            });
            window.addEventListener("keydown", closeWithEscape);
            panel.append(closeButton, header, frameWrap, footer);
            backdrop.append(panel);
            document.body.append(backdrop);
            document.body.style.overflow = "hidden";
            updateContent();
            closeButton.focus();
          };

          const makeReviewCard = (review, reviewIndex) => {
            const card = makeElement("button", "review-card");
            card.type = "button";
            card.setAttribute("aria-haspopup", "dialog");
            card.addEventListener("click", () => openReviewModal(reviewIndex));

            const image = makeElement("img");
            image.src = review.image;
            image.alt = review.title;

            const copy = makeElement("div", "blog-card-copy");
            const meta = makeElement("p", "blog-meta");
            meta.append(makeElement("span", "", review.category), document.createTextNode(review.date));
            copy.append(meta, makeElement("h3", "", review.title), makeElement("p", "", review.excerpt));

            const footer = makeElement("div", "blog-card-footer");
            footer.append(makeElement("b", "", "베리굿 웨딩 김다애 플래너"), makeElement("span", "", "후기 상세 보기 →"));
            copy.append(footer);
            card.append(image, copy);
            return card;
          };

          const changeReviewPage = (nextPage) => {
            reviewPage = Math.min(Math.max(nextPage, 1), totalReviewPages);
            renderReviews();
            document.getElementById("reviews")?.scrollIntoView({ behavior: "smooth", block: "start" });
          };

          const makePageButton = (label, page, options = {}) => {
            const button = makeElement("button", options.className || "", label);
            button.type = "button";
            button.disabled = Boolean(options.disabled);
            if (options.label) button.setAttribute("aria-label", options.label);
            if (page === reviewPage && !options.arrow) {
              button.classList.add("active");
              button.setAttribute("aria-current", "page");
            }
            button.addEventListener("click", () => changeReviewPage(page));
            return button;
          };

          const renderPagination = () => {
            if (!pagination) return;
            const pageStart = Math.min(Math.max(reviewPage - 2, 1), Math.max(totalReviewPages - 4, 1));
            const pageEnd = Math.min(pageStart + 4, totalReviewPages);
            const controls = [makePageButton("‹", reviewPage - 1, { className: "page-arrow", disabled: reviewPage === 1, label: "이전 후기 페이지", arrow: true })];

            if (pageStart > 1) {
              controls.push(makePageButton("1", 1), makeElement("span", "page-ellipsis", "…"));
            }
            for (let page = pageStart; page <= pageEnd; page += 1) controls.push(makePageButton(String(page), page));
            if (pageEnd < totalReviewPages) {
              controls.push(makeElement("span", "page-ellipsis", "…"), makePageButton(String(totalReviewPages), totalReviewPages));
            }
            controls.push(makePageButton("›", reviewPage + 1, { className: "page-arrow", disabled: reviewPage === totalReviewPages, label: "다음 후기 페이지", arrow: true }));
            pagination.replaceChildren(...controls);
          };

          function renderReviews() {
            if (!reviewList) return;
            const start = (reviewPage - 1) * reviewsPerPage;
            reviewList.replaceChildren(...reviews.slice(start, start + reviewsPerPage).map((review, index) => makeReviewCard(review, start + index)));
            renderPagination();
          }

          renderReviews();

          const bouquetCards = Array.from(document.querySelectorAll(".bouquet-card"));
          const bouquetMore = document.querySelector(".bouquet-more");
          const bouquetCount = document.querySelector(".bouquet-count");
          let visibleBouquets = Math.min(12, bouquetCards.length);

          const openBouquetModal = (initialIndex) => {
            if (!bouquetCards.length) return;
            let currentIndex = initialIndex;
            const trigger = bouquetCards[initialIndex];
            const previousOverflow = document.body.style.overflow;
            const backdrop = makeElement("div", "bouquet-modal-backdrop");
            const panel = makeElement("article", "bouquet-modal-panel");
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-modal", "true");
            panel.setAttribute("aria-labelledby", "bouquet-modal-title");

            const closeButton = makeElement("button", "bouquet-modal-close", "×");
            closeButton.type = "button";
            closeButton.setAttribute("aria-label", "부케 사진 닫기");

            const header = makeElement("header", "bouquet-modal-header");
            const kicker = makeElement("p", "", "DAAEPL BOUQUET ARCHIVE");
            const headerRow = makeElement("div");
            const title = makeElement("h2", "", "#다애플부케");
            title.id = "bouquet-modal-title";
            const headerCount = makeElement("b");
            headerCount.setAttribute("aria-live", "polite");
            headerRow.append(title, headerCount);
            header.append(kicker, headerRow);

            const imageWrap = makeElement("div", "bouquet-modal-image-wrap");
            const frame = makeElement("iframe", "bouquet-modal-frame");
            frame.loading = "lazy";
            frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
            frame.allowFullscreen = true;
            imageWrap.append(frame);

            const footer = makeElement("div", "bouquet-modal-footer");
            const navigation = makeElement("nav", "bouquet-modal-navigation");
            navigation.setAttribute("aria-label", "부케 사진 이동");
            const previousButton = makeElement("button", "", "← 이전 부케");
            previousButton.type = "button";
            const navigationCount = makeElement("b");
            navigationCount.setAttribute("aria-live", "polite");
            const nextButton = makeElement("button", "", "다음 부케 →");
            nextButton.type = "button";
            navigation.append(previousButton, navigationCount, nextButton);

            const source = makeElement("div", "bouquet-modal-source");
            const sourceNote = makeElement("small", "", "좌우 버튼이나 키보드 방향키로 다음 사진을 볼 수 있습니다.");
            const originalLink = makeElement("a", "", "인스타그램 원문 확인 ↗");
            originalLink.target = "_blank";
            originalLink.rel = "noreferrer";
            source.append(sourceNote, originalLink);
            footer.append(navigation, source);

            const updateContent = () => {
              const card = bouquetCards[currentIndex];
              const originalUrl = card.dataset.instagramUrl || "https://www.instagram.com/daae_gi/";
              frame.src = getInstagramEmbedUrl(originalUrl);
              frame.title = (card.getAttribute("aria-label")?.replace(" 크게 보기", "") || "다애플 부케") + " 원본 게시물";
              const countText = (currentIndex + 1) + " / " + bouquetCards.length;
              headerCount.textContent = countText;
              navigationCount.textContent = countText;
              originalLink.href = originalUrl;
            };

            const moveBouquet = (offset) => {
              currentIndex = (currentIndex + offset + bouquetCards.length) % bouquetCards.length;
              updateContent();
            };

            const close = () => {
              window.removeEventListener("keydown", handleKeyboard);
              document.body.style.overflow = previousOverflow;
              backdrop.remove();
              trigger.focus();
            };

            const handleKeyboard = (event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                moveBouquet(-1);
              }
              if (event.key === "ArrowRight") {
                event.preventDefault();
                moveBouquet(1);
              }
              if (event.key === "Tab") {
                const focusable = Array.from(panel.querySelectorAll("button, a[href]"));
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first.focus();
                }
              }
            };

            closeButton.addEventListener("click", close);
            previousButton.addEventListener("click", () => moveBouquet(-1));
            nextButton.addEventListener("click", () => moveBouquet(1));
            backdrop.addEventListener("mousedown", (event) => {
              if (event.target === backdrop) close();
            });
            window.addEventListener("keydown", handleKeyboard);
            panel.append(closeButton, header, imageWrap, footer);
            backdrop.append(panel);
            document.body.append(backdrop);
            document.body.style.overflow = "hidden";
            updateContent();
            closeButton.focus();
          };

          const renderBouquets = () => {
            bouquetCards.forEach((card, index) => { card.hidden = index >= visibleBouquets; });
            if (bouquetCount) bouquetCount.textContent = visibleBouquets + " / " + bouquetCards.length;
            if (bouquetMore) bouquetMore.hidden = visibleBouquets >= bouquetCards.length;
          };

          bouquetMore?.addEventListener("click", () => {
            visibleBouquets = Math.min(visibleBouquets + 12, bouquetCards.length);
            renderBouquets();
          });
          bouquetCards.forEach((card, index) => {
            card.addEventListener("click", () => openBouquetModal(index));
          });
          renderBouquets();

          const sketchCards = Array.from(document.querySelectorAll(".sketch-card"));

          const openSketchModal = (initialIndex) => {
            if (!sketchCards.length) return;
            let currentIndex = initialIndex;
            const trigger = sketchCards[initialIndex];
            const previousOverflow = document.body.style.overflow;
            const backdrop = makeElement("div", "sketch-modal-backdrop");
            const panel = makeElement("article", "sketch-modal-panel");
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-modal", "true");
            panel.setAttribute("aria-labelledby", "sketch-modal-title");
            panel.setAttribute("aria-describedby", "sketch-modal-help");

            const closeButton = makeElement("button", "sketch-modal-close", "×");
            closeButton.type = "button";
            closeButton.setAttribute("aria-label", "다애플 스케치 닫기");

            const header = makeElement("header", "sketch-modal-header");
            const kicker = makeElement("p", "", "DAAEPLAN WEDDING SKETCH");
            const headerRow = makeElement("div");
            const title = makeElement("h2", "", "다애플 스케치");
            title.id = "sketch-modal-title";
            const headerCount = makeElement("b");
            headerCount.setAttribute("aria-live", "polite");
            headerRow.append(title, headerCount);
            header.append(kicker, headerRow);

            const imageWrap = makeElement("div", "sketch-modal-image-wrap");
            const image = makeElement("img", "sketch-modal-image");
            imageWrap.append(image);

            const footer = makeElement("div", "sketch-modal-footer");
            const navigation = makeElement("nav", "sketch-modal-navigation");
            navigation.setAttribute("aria-label", "다애플 스케치 이동");
            const previousButton = makeElement("button", "", "← 이전 스케치");
            previousButton.type = "button";
            const navigationCount = makeElement("b", "sketch-modal-count");
            navigationCount.setAttribute("aria-live", "polite");
            const nextButton = makeElement("button", "", "다음 스케치 →");
            nextButton.type = "button";
            navigation.append(previousButton, navigationCount, nextButton);

            const help = makeElement("p", "sketch-modal-help", "좌우 버튼이나 키보드 방향키로 다음 스케치를 볼 수 있습니다.");
            help.id = "sketch-modal-help";
            footer.append(navigation, help);

            const updateContent = () => {
              const card = sketchCards[currentIndex];
              const thumbnail = card.querySelector("img");
              image.src = thumbnail?.currentSrc || thumbnail?.src || "";
              image.alt = card.dataset.sketchAlt || "다애플 스케치 드레스 투어 기록";
              const countText = (currentIndex + 1) + " / " + sketchCards.length;
              headerCount.textContent = countText;
              navigationCount.textContent = countText;
            };

            const moveSketch = (offset) => {
              currentIndex = (currentIndex + offset + sketchCards.length) % sketchCards.length;
              updateContent();
            };

            const close = () => {
              window.removeEventListener("keydown", handleKeyboard);
              document.body.style.overflow = previousOverflow;
              backdrop.remove();
              trigger.focus();
            };

            const handleKeyboard = (event) => {
              if (event.key === "Escape") close();
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                moveSketch(-1);
              }
              if (event.key === "ArrowRight") {
                event.preventDefault();
                moveSketch(1);
              }
              if (event.key === "Tab") {
                const focusable = Array.from(panel.querySelectorAll("button, a[href]"));
                if (!focusable.length) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first.focus();
                }
              }
            };

            closeButton.addEventListener("click", close);
            previousButton.addEventListener("click", () => moveSketch(-1));
            nextButton.addEventListener("click", () => moveSketch(1));
            backdrop.addEventListener("mousedown", (event) => {
              if (event.target === backdrop) close();
            });
            window.addEventListener("keydown", handleKeyboard);
            panel.append(closeButton, header, imageWrap, footer);
            backdrop.append(panel);
            document.body.append(backdrop);
            document.body.style.overflow = "hidden";
            updateContent();
            closeButton.focus();
          };

          sketchCards.forEach((card, index) => {
            card.addEventListener("click", () => openSketchModal(index));
          });

        })();
      </script></body>`,
    );

  await rewriteCssAssets(outputDir);
  await writeFile(path.join(outputDir, "index.html"), html, "utf8");
  await writeFile(path.join(outputDir, "404.html"), html, "utf8");
  await writeFile(path.join(outputDir, ".nojekyll"), "", "utf8");
  await writeFile(path.join(outputDir, "CNAME"), "www.kimdaae.com\n", "utf8");
} catch (error) {
  if (serverError) process.stderr.write(serverError);
  throw error;
} finally {
  server.kill();
}

console.log(`GitHub Pages export created at ${outputDir}`);
