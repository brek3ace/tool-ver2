var data = [];
(function () {
    function init() {
        var style = document.createElement("style");
        style.innerHTML = `
            p::selection {
                background: transparent;
                color: inherit;
            }
            html, body, p, div, span, td, li, h1, h2, h3, h4, h5, h6 {
                -webkit-user-select: text !important;
                -moz-user-select: text !important;
                user-select: text !important;
            }
        `;
        var table = document.querySelectorAll("table");
        table.forEach((item) => {
            item.style.fontSize = "16px";
        });
        (document.head || document.documentElement).appendChild(style);

        // Chặn script trên trang web cản bôi đen / menu chuột phải (capture phase trên window)
        ["selectstart", "copy", "contextmenu"].forEach((evt) => {
            window.addEventListener(evt, (e) => e.stopPropagation(), true);
        });
        document.addEventListener("keydown", (e) => e.stopPropagation(), true);

        const customButton = document.createElement("button");
        customButton.className = "custom-button";
        customButton.type = "button";
        customButton.style.position = "absolute";
        customButton.style.display = "none";
        customButton.style.border = "none";
        customButton.style.fontFamily = "Hevetica, Arial, sans-serif";
        customButton.style.fontSize = "16px";
        customButton.style.background = "white";
        customButton.style.color = "black";
        document.body.appendChild(customButton);

        function showAnswerAtRect(text, rect) {
            customButton.textContent = text;
            customButton.style.left = 75 + "px";
            customButton.style.top = (rect ? rect.top + window.scrollY + 30 : window.scrollY + 75) + "px";
            customButton.style.display = "block";
        }

        function hideAnswer() {
            customButton.style.display = "none";
        }

        function normalizeText(str) {
            return String(str || "")
                .toLowerCase()
                .replace(/<\/?p>|\\n|\?|:/g, "")
                .replace(/&nbsp;/g, " ")
                .replace(/""/g, "")
                .replace(/\s+/g, " ")
                .trim();
        }

        let normalizedDataCache = null;
        function getNormalizedData() {
            if (normalizedDataCache && normalizedDataCache.length === data.length) {
                return normalizedDataCache;
            }
            normalizedDataCache = data.map((item) => ({
                rawQuestion: item.question,
                question: normalizeText(item.question),
                answer: String(item.answer || "").trim(),
            }));
            return normalizedDataCache;
        }

        function findAnswerByText(rawText) {
            const needle = normalizeText(rawText);
            if (!needle) return null;
            const list = getNormalizedData();
            for (let i = 0; i < list.length; i++) {
                if (list[i].question.includes(needle) || needle.includes(list[i].question)) {
                    return list[i].answer;
                }
            }
            return null;
        }

        function findAnswerFromElement(el) {
            if (!el) return null;
            let cur = el.nodeType === 1 ? el : el.parentElement;
            for (let depth = 0; cur && depth < 4; depth++) {
                const text = cur.innerText || cur.textContent || "";
                const trimmed = text.trim();
                if (trimmed.length >= 6 && trimmed.length <= 600) {
                    const matched = findAnswerByText(trimmed);
                    if (matched) return matched;
                }
                cur = cur.parentElement;
            }
            return null;
        }

        document.addEventListener("selectionchange", function () {
            const selectedText = getSelectedText().trim();
            if (!selectedText) {
                hideAnswer();
                return;
            }

            const matched = findAnswerByText(selectedText);
            const displayText = matched || "Không tồn tại đáp án trong cơ sở dữ liệu";
            const selection = window.getSelection();
            if (selection && selection.rangeCount > 0) {
                const range = selection.getRangeAt(0);
                const rect = range.getBoundingClientRect();
                showAnswerAtRect(displayText, rect);
            }
        });

        var btnCauHoi = document.querySelectorAll("span[name='questionlabel']");
        btnCauHoi.forEach((btn) => {
            btn.addEventListener("click", function (e) {
                const ok = CheckAllQuest();
                if (!ok) {
                    const fallbackAnswer = findAnswerFromElement(e.target);
                    const rect = e.target && e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null;
                    showAnswerAtRect(fallbackAnswer || "Không tìm thấy DOM câu hỏi phù hợp", rect);
                }
            });
        });

        // Fallback khi trang chặn bôi đen hoàn toàn: giữ Alt + click để tra cứu
        document.addEventListener(
            "click",
            (e) => {
                if (!e.altKey) return;
                const matched = findAnswerFromElement(e.target);
                if (matched) {
                    const rect = e.target && e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null;
                    showAnswerAtRect(matched, rect);
                }
            },
            true
        );

        function getSelectedText() {
            if (window.getSelection) {
                return window.getSelection().toString();
            } else if (document.selection && document.selection.type !== "Control") {
                return document.selection.createRange().text;
            }
            return "";
        }

        function trimAndReplace(str) {
            return String(str || "")
                .trim()
                .replace(/\s+/g, " ")
                .replace(/<\/?p>|\\n|\?|:/g, "")
                .replace(/&nbsp;/g, "")
                .replace(/""/g, "");
        }

        function CheckAllQuest() {
            var quest = document.querySelectorAll('td[style="vertical-align: top; font-weight: bold"] p');
            if (quest.length == 0) {
                quest = document.querySelectorAll('td[style="vertical-align:top;font-weight:bold;"] p');
            }
            var choose = document.querySelectorAll("tr td span p");
            var inputCheck = document.querySelectorAll("tr td input[type='radio']");

            // Nếu DOM bị đổi cấu trúc / không tìm thấy các selector cần thiết -> báo fallback về vị trí chuột
            if (quest.length === 0 || choose.length === 0 || inputCheck.length === 0) {
                return false;
            }

            var questionDataAll = [];
            for (let i = 0; i < quest.length; i++) {
                var onecauhoi = trimAndReplace(quest[i].innerText);
                var fourdapan = [];

                for (let j = 0; j < 4; j++) {
                    const chooseEl = choose[i * 4 + j];
                    fourdapan.push(chooseEl ? trimAndReplace(chooseEl.innerText) : "");
                }

                if (questionDataAll.length > 59) break;
                questionDataAll.push({ question: onecauhoi, answer: fourdapan });
            }

            let matchedCount = 0;
            const list = getNormalizedData();
            for (let i = 0; i < questionDataAll.length; i++) {
                const matchedData = list.find((item) =>
                    item.question.includes(normalizeText(questionDataAll[i].question))
                );

                if (matchedData) {
                    const cleanExpected = normalizeText(matchedData.answer);
                    const matchedAnswerIndex = questionDataAll[i].answer.findIndex((answer) =>
                        normalizeText(answer).includes(cleanExpected)
                    );

                    if (matchedAnswerIndex !== -1 && inputCheck[i * 4 + matchedAnswerIndex]) {
                        inputCheck[i * 4 + matchedAnswerIndex].checked = true;
                        matchedCount++;
                    }
                }
            }

            return matchedCount > 0;
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();

data = [
    {
        question: "Hệ thống nào sau đây không có trên ôtô?",
        answer: "Cơ cấu định lượng",
    },
    {
        question: "Hệ thống nào sau đây không có trên động cơ ôtô?",
        answer: "Hệ thống định tâm",
    },
    {
        question: "Các chi tiết, cụm chi tiết sau đây thuộc về hệ thống truyền động của ôtô, ngoại trừ?",
        answer: "Bộ tăng áp suất",
    },
    {
        question: "Để động cơ có thể hoạt động ổn định trong thời gian dài thì ngoài các hệ thống: hệ thống đánh lửa, hệ thống bôi trơn, hệ thống làm mát thì còn cần có hệ thống nào sau đây ?",
        answer: ". Hệ thống cung cấp nhiên liệu.",
    },
    {
        question: "Động cơ được lắp trên trên ôtô có công dụng?",
        answer: "Cung cấp công suất cho xe ôtô",
    },
    {
        question: "Hệ thống làm mát trên động cơ ô tô có công dụng gì?",
        answer: "Làm mát, ổn định nhiệt độ cho động cơ",
    },
    {
        question: "Trong động cơ xăng “Hỗn hợp giữa hơi xăng và không khí được hòa trộn thật đều và đúng tỷ lệ” được gọi là?",
        answer: "Hòa khí công tác",
    },
    {
        question: "Trong động cơ 4 kỳ(thì), thì “kỳ(thì)” được định nghĩa là ?",
        answer: "Là thời gian MCCT thay đổi trạng thái trong nửa vòng quay của trục khuỷu",
    },
    {
        question: "Trong động cơ đốt trong “Toàn bộ sự thay đổi trạng thái (thể tích, áp suất, nhiệt đô) của MCCT từ khi mới đưa vào xylanh cho tới khi được thải ra ngoài” được gọi là ?",
        answer: "Một chu kỳ",
    },
    {
        question: "Trong động cơ đốt trong, khái niệm “Điểm chết/tử điểm” được hiểu là ?",
        answer: "Là vị trí cuối cùng của piston trong lòng xylanh mà ở đó nó không thể di chuyển được nữa",
    },
    {
        question: "Khoảng chạy píttông (S) là gì ?",
        answer: "Là khoảng cách từ ĐCT đến ĐCD",
    },
    {
        question: "Khi nói về hành trình piston, người ta đưa ra ba khái niệm là: hành trình ngắn; hành trình dài; hành trình vuông. Vậy em hiểu “Hành trình ngắn” là gì ?",
        answer: ". Là hành trình có D > S",
    },
    {
        question: "Khi nói về hành trình piston, người ta đưa ra ba khái niệm là: hành trình ngắn; hành trình dài; hành trình vuông. Vậy em hiểu “Hành trình dài” là gì ?",
        answer: ". Là hành trình có D < S",
    },
    {
        question: "Khi nói về hành trình piston, người ta đưa ra ba khái niệm là: hành trình ngắn; hành trình dài; hành trình vuông. Vậy em hiểu “Hành trình vuông” là gì ?",
        answer: ". Là hành trình có D = S",
    },
    {
        question: "Tỷ số nén (Ɛ ) là ?",
        answer: "Tỷ số giữa thể tích toàn bộ của xylanh và thể tích buồng đốt",
    },
    {
        question: "Động cơ 2 thì là động cơ khi hòan thành xong 1 chu kỳ công tác thì ?",
        answer: "Trục khuỷu quay 1 vòng",
    },
    {
        question: "Động cơ 4 thì là động cơ khi hòan thành xong 1 chu kỳ công tác thì ?",
        answer: "Trục khuỷu quay 2 vòng",
    },
    {
        question: "Góc lệch công tác của động cơ 4 thì 4 xylanh là?",
        answer: "180",
    },
    {
        question: "Góc lệch công tác của động cơ 4 thì 6 xylanh là?",
        answer: "120",
    },
    {
        question: "Góc lệch công tác của động 360 cơ 4 thì 8 xylanh là?",
        answer: ". 90",
    },
    {
        question: "Góc lệch công tác của động cơ 4 thì 10 xylanh là?",
        answer: ". 72",
    },
    {
        question: "Góc lệch công tác của động cơ 4 thì 12 xylanh là?",
        answer: "60",
    },
    {
        question: "Tỷ số nén (Ɛ ) trong động cơ xăng thường ở trong khoảng ?",
        answer: "= 7 ",
    },
    {
        question: "Xe Toyota Hiace sử dụng loại động cơ 2RZ-FE, là loại động cơ 4 xylanh thẳng hàng có:  D = 95mm, S = 86mm. Tính thề tích công tác của động cơ?",
        answer: "2.438 cm3",
    },
    {
        question: "Xe Isuzu Hi - Lander V-Spec sử dụng loại động cơ 4AJ1 Diesel là loại động cơ 4 xylanh thẳng hàng có: D = 93mm, S = 90mm. Tính thề tích công tác của động cơ?",
        answer: "2.445 cm3",
    },
    {
        question: "Xe Mazda Premacy sử dụng loại động cơ 4 xylanh thẳng hàng có:  D = 83mm, S = 85mm. Tính thề tích công tác của động cơ?",
        answer: "1.839 cm3",
    },
    {
        question: "Xe Ford Pinto sử dụng loại động cơ 4 xylanh thẳng hàng có: D = 90mm, S = 78,5mm. Tính thề tích công tác của động cơ?",
        answer: "1.996 cm3",
    },
    {
        question: "Xe Suzuki Vitara sử dụng loại động cơ 4 xylanh thẳng hàng có: D = 75mm, Vh = 1.590 cm3. Tính hành trình của piston S=?",
        answer: "90 mm",
    },
    {
        question:
            "Xe Mazda Premacy sử dụng loại động cơ G16B SOHC với 4 xylanh thẳng hàng có thề tích công tác của động cơ Vh = 1.590 cm3. Tính thể tích buồng đốt của một xylanh biết tỷ số nén của động cơ là 9,5?",
        answer: "46,8 cm3",
    },
    {
        question: "Xupáp hút mở sớm 120  tức là?",
        answer: "Xupáp hút bắt đầu mở ra trước khi píttông tới ĐCT 12",
    },
    {
        question: "Xupáp thoát mở sớm 250  tức là?",
        answer: "Xupáp thoát bắt đầu mở ra trước khi píttông tới ĐCD 25",
    },
    {
        question: "Xupáp hút đóng trễ 350  tức là?",
        answer: "Xupáp hút đóng kín sau khi píttông qua khỏi ĐCD 35",
    },
    {
        question: "Xupáp thoát đóng trễ 180  tức là?",
        answer: "Xupáp thoát đóng kín sau khi píttông qua khỏi ĐCT 18",
    },
    {
        question: "Thứ  tự công tác của động cơ 4 xylanh thường là?",
        answer: ". 1 – 3 – 4 – 2",
    },
    {
        question: "Thứ  tự công tác của động cơ 6 xylanh thường là?",
        answer: ". 1 – 5 – 3 – 6 – 2 – 4",
    },
    {
        question: "Thứ  tự công tác của động cơ V8 xylanh thường là ?",
        answer: ". 1 – 5 – 4 – 8 – 6 – 3 – 7 – 2",
    },
    {
        question: "Thứ  tự công tác của động cơ V12 xylanh thường là ?",
        answer: ". 1-12-5-8-3-10-6-7-2-11-4-9",
    },
    {
        question: "Cùng một dung tích, động cơ xăng 2 thì tiêu hao nhiên liệu nhiều hơn động cơ 4 thì trên cùng một quãng đường hoạt động vì?",
        answer: "Do lượng hòa khí nạp vào xy lanh bị khí cháy cuốn theo ra ngoài.",
    },
    {
        question: "Trong động cơ 4 thì có hai lần piston ở ĐCT trong một chu kỳ công tác. Ngoài thời điểm  là “cuối nén-đầu nổ”, và thời điểm nào sau đây?",
        answer: "Cuối xả – đầu hút",
    },
    {
        question: "Trong thì nạp của động cơ, các điều sau xảy ra, ngoại trừ?",
        answer: "Buồng đốt cháy",
    },
    {
        question: "Trong thì nén của động cơ, các điều sau xảy ra, ngoại trừ?",
        answer: "Píttông chuyển động xuống",
    },
    {
        question: "Trong thì cháy của động cơ, các điều sau xảy ra, ngoại trừ?",
        answer: "Hai xupáp nạp, thải mở",
    },
    {
        question: "Trong động cơ xăng, hỗn hợp nhiên liệu bốc cháy do?",
        answer: "Tia lửa từ bugi",
    },
    {
        question: "Trong động cơ Diesel, nhiên liệu bốc cháy do nhiều nguyên nhân, ngoại trừ?",
        answer: "Nhiệt tia lửa từ bugi",
    },
    {
        question: "Thứ tự công tác của động cơ là gì ?",
        answer: "Thứ tự xy lanh thực hiện thì sinh công",
    },
    {
        question: "Hãy cho biết những yếu tố nào dưới đây là sai đối với động cơ Diesel?",
        answer: "Bugi đánh lửa để khởi động động cơ",
    },
    {
        question: "Suất tiêu hao nhiên liệu ge (g/kW.giờ) của động cơ Xăng khi đầy tải là khoảng ?",
        answer: "285 ÷ 380 (g/kW.giờ)",
    },
    {
        question: "Suất tiêu hao nhiên liệu ge (g/kW.giờ) của động cơ Diesel khi đầy tải là khoảng ?",
        answer: "220 ÷ 285 (g/kW.giờ)",
    },
    {
        question: "Hịêu suất nhiệt của động cơ Diesel ngày nay nằm trong khoảng ?",
        answer: "25 ÷ 45%",
    },
    {
        question: "Trong thực tế, người ta thấy hiệu suất nhiệt của động cơ Diesel lớn hơn của động cơ Xăng nhờ vào nhiều yếu tố. Song trong các yếu tố sau, yếu tố nào là chính?",
        answer: "Tỷ số nén cao hơn hẳn động cơ Xăng",
    },
    {
        question: "Ắc quy , máy khởi động, các relay điều khiển và relay bảo vệ khởi động thuộc hệ thống:",
        answer: "Starting system",
    },
    {
        question: "Ắc quy, máy phát điện, các relay đèn báo nạp, tiết chế điện thuộc hệ thống:",
        answer: "Charging system",
    },
    {
        question: "Ắc quy, khóa điện, bộ chia điện, biến  áp đánh lửa hay bobine, bougie thuộc hệ thống:",
        answer: "Ignition system",
    },
    {
        question: "Đồng hồ và đèn báo trên táp lô, đồng hồ đo tốc độ động cơ, đồng hồ đo tốc độ xe, đồng hồ đo nhiên liệu và nhiệt độ nước làm mát thuộc hệ thống:",
        answer: "Information system",
    },
    {
        question: "Điều khiển phun xăng, đánh lửa  thuộc hệ thống:",
        answer: "Engine control system",
    },
    {
        question: "Điều khiển phanh, lái, hộp số tự động, lực kéo thuộc hệ thống:",
        answer: "Automotive control system",
    },
    {
        question: "Máy nén, giàn nóng, van tiết lưu, giàn lạnh thuộc hệ thống:",
        answer: "Air conditioning  system",
    },
    {
        question: "Fuel injection control là gì?",
        answer: "Điều khiển kim phun nhiên liệu",
    },
    {
        question: "Common rail injection control:",
        answer: "Điều khiển phun dầu Diesel",
    },
    {
        question: "Thể tích không gian giới hạn bởi, nắp máy và đỉnh piston khi piston ở ĐCT gọi là?",
        answer: "Thể tích buồng cháy",
    },
    {
        question: "Kể từ lúc bắt đầu một chu trình mới ở ĐCĐT bốn kỳ cho đến khi trục khuỷu quay được hai vòng thì:",
        answer: "Piston thực hiện được 2 lần đi lên và 2 lần đi xuống",
    },
    {
        question: "Động cơ diesel không có bugi vì?",
        answer: "Tỉ số nén lớn, nhiên liệu có khả năng tự cháy",
    },
    {
        question: "Khi 2 xu páp đóng kín, khi piston di chuyển từ ĐCT xuống ĐCD là kỳ nào của chu trình?",
        answer: "Kỳ nổ",
    },
    {
        question: "Ở ĐCĐT 2 kỳ, người ta phân biệt 2 kỳ này bằng cách nào sau đây?",
        answer: "Không có cách nào được nêu là đúng",
    },
    {
        question: "Trong một chu trình làm việc của động cơ 2 kỳ, trục khuỷu quay bao nhiêu độ?",
        answer: ". 360",
    },
    {
        question: "Một chu trình làm việc của động cơ 4 kỳ, trục khuỷu và trục cam quay bao nhiêu vòng?",
        answer: ". Trục khuỷu quay 2 vòng, trục cam quay 1 vòng",
    },
    {
        question: "Động cơ nào thường dùng piston đóng mở cửa nạp, cửa thải?",
        answer: ". Động cơ xăng 2 kỳ công suất nhỏ",
    },
    {
        question: "Trên các động cơ Xăng ngày nay, thân máy thường đươc chế tạo bằng vật liệu nào sau đây?",
        answer: "Nhôm hợp kim",
    },
    {
        question: "Các động cơ Diesel trên ôtô ngày nay, thân máy thường được chế tạo bằng vật liệu nào sau đây?",
        answer: "Gang hợp kim",
    },
    {
        question: "Trên các động cơ Diesel công suất lớn, thân máy thường được chế tạo bằng vật liệu nào sau đây:",
        answer: "Thép tấm",
    },
    {
        question: "Thân máy trên các động cơ đốt trong loại vừa và nhỏ thường được chế tạo bằng phương pháp nào sau đây:",
        answer: "Đúc",
    },
    {
        question: "Thân máy trên các động cơ đốt trong công suất lớn thường được chế tạo bằng phương pháp nào sau đây:",
        answer: ". Hàn",
    },
    {
        question: "Nòng xylanh trong động cơ có công dụng:",
        answer: "Dẫn hướng cho píttông chuyển động",
    },
    {
        question: "Đối với động cơ đốt trong làm mát bằng chất lỏng, khoảng trống giữa vách ngoài nòng xylanh với vỏ thân máy được gọi là?",
        answer: "Áo nước làm mát",
    },
    {
        question: "Trên các động cơ cỡ lớn các nòng xylanh được đúc rời đối với thân máy nhằm mục đích:",
        answer: "Thuận tiện cho việc thay thế và sữa chữa",
    },
    {
        question: "Chi tiết quan trọng nhất trong kết cấu của thân máy là lót xylanh. Người ta chia làm mấy loại xylanh:",
        answer: "2 loại",
    },
    {
        question: "Tầng lót xylanh (sơmi khô, ướt) được ép vào đâu?",
        answer: "Thân máy",
    },
    {
        question: "Đệm làm kín giữa xylanh và thân máy chỉ sử dụng ở loại?",
        answer: "Tầng lót xylanh ướt",
    },
    {
        question: "Tầng lót xylanh khô (sơ mi khô) trong động cơ có đặc điểm là ?",
        answer: "Mỏng và không tiếp xúc trực tiếp với nước làm mát.",
    },
    {
        question: "Khi ráp sơmi (xylanh) vào thân máy, sơ mi thường cao hơn mặt phẳng thân máy nhằm làm gì:",
        answer: "Bao kín buồng đốt hơn",
    },
    {
        question: "Nắp quylát trên động cơ Diesel làm mát bằng nước thường được đúc hay rèn bằng vật liệu gì?",
        answer: "Gang hợp kim.",
    },
    {
        question: "Nắp quylát trên động cơ Xăng làm mát bằng nước thường được đúc bằng vật liệu gì?",
        answer: "Nhôm hợp kim",
    },
    {
        question: "Nắp quylát trên động cơ Diesel làm mát bằng gió thường được đúc bằng vật liệu gì?",
        answer: "Nhôm hợp kim",
    },
    {
        question: "Nắp quylát mà dùng xupáp đặt, xupáp và đế xupáp được lắp ở đâu?:",
        answer: "Trên thân máy",
    },
    {
        question: "Nắp quylát mà dùng xupáp treo, xupáp và đế xupáp được lắp ở đâu?:",
        answer: "Trên Nắp máy",
    },
    {
        question: "Nắp quylát (nắp máy) có công dụng:",
        answer: "Kết hợp với xylanh, píttông tạo thành buồng đốt",
    },
    {
        question: "Ngoài nhiệm vụ là truyền lực khí cháy cho thanh truyền cũng như nhận lực của thanh truyền để nén khí thì quả píttông còn có nhiệm vụ?",
        answer: "Kết hợp với xylanh, nắp máy tạo thành buồng đốt",
    },
    {
        question: "Píttiông đỉnh bằng có ưu điểm :",
        answer: "Đơn giản, dễ chế tạo",
    },
    {
        question: "Quả píttông thường chế tạo dạng côn, với đường kính:",
        answer: "Trên nhỏ, dưới to  hơn",
    },
    {
        question: "Quả píttông thường chế tạo dạng ôval, với đường kính:",
        answer: "Phương song song với chốt nhỏ hơn phương vuông góc với chốt",
    },
    {
        question: "Nhiệt độ ở đỉnh píttông khi động cơ hoạt động thường là:",
        answer: "500",
    },
    {
        question: "Phần dưới của quả píttông, nơi chốt píttông được cắt bớt nhằm:",
        answer: "Giảm trọng lượng quả píttông",
    },
    {
        question: "Động cơ công suất cao thường sử dụng píttông:",
        answer: "Píttông dập nóng",
    },
    {
        question: "Nếu đầu píttông quá nóng sẽ dẫn đến:",
        answer: "Hiện tượng cháy tự động trong động cơ",
    },
    {
        question: "Khi động cơ hoạt động, phần giản nở nhiều nhất của píttông là:",
        answer: "Phần đầu píttông",
    },
    {
        question: "Trên một số loại píttông ở động cơ xăng người ta có sẻ rãnh bên hông quả píttông nhằm mục đích?",
        answer: "Tránh hiện tượng bó kẹt píttông khi động cơ hoạt động",
    },
    {
        question: "Chốt píttông là một chi tiết nối ghép giữa píttông với thanh truyền, nó được chế tạo từ vật liệu nào sau đây?",
        answer: "Thép hợp kim",
    },
    {
        question: "Việc lắp chốt píttông với píttông và thanh truyền thường có:",
        answer: "3 cách",
    },
    {
        question: "Nhìn vào hình vẽ bên, hãy cho biết đây là phương pháp lắp ghép chốt píttông gì?",
        answer: "Cố định chốt trong đầu nhỏ thanh truyền",
    },
    {
        question: "Chốt píttông bắt cứng trong lỗ chốt píttông có ưu điểm chính là?",
        answer: "Không cần bôi trơn giữa chốt với bệ chốt",
    },
    {
        question: "Chốt píttông gắn cứng trong đầu nhỏ thanh truyền có ưu điểm chính là ?",
        answer: "Không cần bôi trơn giữa chốt với đầu nhỏ thanh truyền",
    },
    {
        question: "Chốt píttông gắn cứng vào đầu nhỏ thanh truyền có nhược điểm chính là ?",
        answer: "Chốt píttông bị mài mòn không đều",
    },
    {
        question: "Chốt píttông xoay tự do có ưu điểm chính là?",
        answer: "Chốt píttông được mài mòn đều",
    },
    {
        question: "Bạc xéc măng thường được chế tạo từ vật liệu nào sau đây?",
        answer: "Gang xám pha hợp kim",
    },
    {
        question: "Bạc xéc măng hơi có nhiệm vụ gì?",
        answer: "Bao kín buồng đốt tránh lọt khí",
    },
    {
        question: "Bạc xéc măng nhớt có nhiệm vụ gì?",
        answer: "Ngăn dầu bôi trơn sục lên buồng đốt",
    },
    {
        question: "Nhiệm vụ chính của thanh truyền là gì?",
        answer: "Là chi tiết trung gian kết nối giữa píttông và trục khuỷu (cốt máy)",
    },
    {
        question: "Vật liệu dùng để làm thanh truyền trên các xe ôtô du lịch thường là:",
        answer: "Thép hợp kim",
    },
    {
        question: "Vật liệu dùng để làm bạc lót đầu nhỏ thanh truyền thường là:",
        answer: "Đồng thau",
    },
    {
        question: "Bulông thanh truyền trong động cơ đốt trong có nhiệm vụ?",
        answer: "Ghép nối hai nửa đầu to thanh truyền",
    },
    {
        question: "Công dụng nào sau đây là công dụng chính của trục khuỷu?",
        answer: "Nhận lực từ píttông-thanh truyền tạo môment quay",
    },
    {
        question: "Công dụng nào sau đây là công dụng chính của trục khuỷu?",
        answer: "Nhận năng lượng từ bánh đà truyền cho cụm thanh truyền-píttông",
    },
    {
        question: "Vật liệu dùng để làm trục khuỷu trên các xe ôtô du lịch thường là:",
        answer: "Thép hợp kim",
    },
    {
        question: "Trục khuỷu là chi tiết quan trọng nhất trong động cơ, nó thường được chế tạo bằng phương pháp nào sau đây?",
        answer: "Dập nóng hoặc dập nguội",
    },
    {
        question: "Bánh đà trên động cơ đốt trong thường được chế tạo bằng vật liệu nào sau đây?",
        answer: "Gang xám",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Thân máy",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Xy lanh động cơ làm mát bằng gió",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Trục khuỷu kiểu treo",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Cơ cấu xupap đặt động cơ I4",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Kết cấu nắp máy động cơ Diesel làm mát bằng gió",
    },
    {
        question: "Trên động cơ xe du lịch kiểu mới, hình bên ngoài trục khuỷu quay còn có trục:",
        answer: "Cân bằng máy",
    },
    {
        question: "Bánh đà tên tiếng anh?",
        answer: "Ring Gear",
    },
    {
        question: "Trục khuỷu tên tiếng anh?",
        answer: "Crankshaft",
    },
    {
        question: "Thanh truyền tên tiếng anh?",
        answer: "Piston rod",
    },
    {
        question: "Chuyển động tịnh tiến của piston được chuyển thành chuyển động quay tròn của trục khuỷu ở kỳ nào của chu trình?",
        answer: "Kỳ nổ",
    },
    {
        question: "Bánh đà của ĐCĐT có công dụng:",
        answer: "Thực hiện tất cả các công việc được nêu",
    },
    {
        question: "Đầu piston có rãnh để lắp xéc măng, các xéc măng được lắp như thế nào?",
        answer: "Xéc măng khí lắp ở trên, xéc măng dầu lắp ở dưới",
    },
    {
        question: "Trong cấu tạo thanh truyền, đầu nhỏ thanh truyền được lắp với chi tiết nào?",
        answer: "Chốt piston",
    },
    {
        question: "Công dụng của hệ thống phân phối khí trên động cơ đốt trong là gì?",
        answer: "Đóng mở xupáp thật đúng lúc đúng thời kì",
    },
    {
        question: "Cơ cấu phối khí trong động cơ phải đảm bảo các yêu cầu, ngoại trừ?",
        answer: "Đơn giản, dễ chế tạo",
    },
    {
        question: "Theo em hiểu thì cơ cấu phối khí xupáp treo trong động cơ đốt trong 4 thì là loại cơ cấu phối khí mà?",
        answer: "Các xupáp được treo trên nắp máy",
    },
    {
        question: "Theo em hiểu thì cơ cấu phối khí xupáp đặt trong động cơ đốt trong 4 thì là loại cơ cấu phối khí mà?",
        answer: "Các xupáp được đặt trên thân máy",
    },
    {
        question: "Trên động cơ xăng hai thì không có cơ cấu phối khí, việc đóng mở các van nạp, van thải là nhờ ?",
        answer: "Quả píttông của động cơ",
    },
    {
        question: "Khi phân loại cơ cấu phối khí, ta phân chúng thành mấy loại?",
        answer: "3 loại",
    },
    {
        question: "Trong cơ cấu phối khí xupáp treo sử dụng:",
        answer: "Dây sên, dây curoa răng",
    },
    {
        question: "Nhông cam thường được bắt và định vị chính xác trên trục cam nhờ vào chi tiết nào sau đây?",
        answer: "Chốt định vị và bulông",
    },
    {
        question: "Trong một số loại động cơ đốt trong, trục cam ngoài nhiệm vụ để điều khiển đóng mở các xupáp, dẫn động bơm nhớt, dẫn động delco chia điện thì nó còn có nhiệm vụ nào sau đây?",
        answer: "Dẫn động bơm nhiên liệu",
    },
    {
        question: "Trong phương pháp dẫn động trục cam trực tiếp, tỷ số truyền giữa bánh răng cốt máy và bánh răng cốt cam là bao nhiêu?",
        answer: "2 : 1",
    },
    {
        question: "Trục cam trên động cơ đốt trong thường được chế tạo bằng vật liệu nào sau đây?",
        answer: "Thép hợp kim",
    },
    {
        question: "Trục cam thường được chế tạo bằng phương pháp nào sau đây?",
        answer: "Dập nóng",
    },
    {
        question: "Vấu cam trên trục cam trong động cơ đốt trong thường có 3 loại là: lồi, lõm, tiếp tuyến. Còn trên động cơ ôtô thường sử dụng loại vấu cam nào:",
        answer: "Vấu Cam lồi",
    },
    {
        question: "Con đội trong cơ cấu phối khí trên động cơ đốt trong ngày nay thường được chế tạo bằng vật liệu nào sau đây?",
        answer: "Gang",
    },
    {
        question: "Trong 4 loại con đội được sử dụng trong động cơ như con đội hình trụ, con đội con lăn, con đội thủy lực thì người ta còn sử dụng loại nào sau đây?",
        answer: "Con đội hình nấm",
    },
    {
        question: "Trong một số loại xe du lịch cao cấp, để tránh gây ra hiện tượng va đập giữa xupáp và cò mổ, người ta sử dụng loại con đội nào sau đây?",
        answer: "Con đội thủy lực",
    },
    {
        question: "Đũa đẩy là một chi tiết trung gian trong cơ cấu phối khí xupáp treo, nhiệm vụ của nó là?",
        answer: "Truyền lực từ con đội tới cò mổ",
    },
    {
        question: "Đũa đẩy trong cơ cấu phối khí trên động cơ đốt trong ngày nay thường được chế tạo bằng vật liệu nào sau đây?",
        answer: "Thép cacbon",
    },
    {
        question: "Cò mổ là một chi tiết trung gian trong cơ cấu phối khí xupáp treo, nhiệm vụ của nó là?",
        answer: "Truyền lực từ đũa đẩy tới xupáp",
    },
    {
        question: "Cò mổ trong cơ cấu phối khí trên động cơ đốt trong ngày nay thường được chế tạo bằng vật liệu nào sau đây ?",
        answer: "Thép cácbon",
    },
    {
        question: "Cò mổ trong cơ cấu phối khí thường được chế tạo bằng phương pháp nào sau đây?",
        answer: "Dập nóng",
    },
    {
        question:
            "Trong một số loại động cơ có nhiệt độ làm việc lớn, xupáp thoát của nó thường được làm rỗng bên trong để chứa một loại dung dịch bên trong để không bị cháy xupáp, đó là dung dịch nào sau đây?",
        answer: "Natri (Na)",
    },
    {
        question: "Đế xupáp (bệ xupáp) thường được ép vào nắp máy để giảm hao mòn cho nắp máy, Vậy bệ xupáp thường được làm bằng vật liệu nào sau đây?",
        answer: "Thép hợp kim",
    },
    {
        question: "Ống kềm là một chi tiết trong cơ cấu phối khí, nhiệm vụ của nó là?",
        answer: "Dẫn hướng cho xupáp chuyển động",
    },
    {
        question: "Ống kềm là một chi tiết trong cơ cấu phối khí, nó được ép vào nắp máy để dễ sửa chữa cũng như tránh hao mòn cho nắp máy. Hãy cho biết nó được chế tạo từ vật liệu nào sau đây?",
        answer: "Gang hợp kim",
    },
    {
        question: "Có loại dùng hai lò xo để đóng xúpáp, hai lò xo này có bước xoắn khác nhau vì sao?",
        answer: "Tránh dao động cộng hưởng làm gãy lò xo và bảo đảm an toàn",
    },
    {
        question: "Hình bên thuộc loại:",
        answer: "4 cylinder inline SOHC 3 valve engine",
    },
    {
        question: "Lò xo xupap làm việc trong điều kiện tải trọng động thay đổi rất đột ngột. Vật liệu chế tạo lò xo xupap thường dùng:",
        answer: "Dây thép có đường kính 3 – 5mm loại thép C65; C65A; 50X ",
    },
    {
        question: "Nhờ chi tiết nào trong cơ cấu phân phối khí mà các xu páp có thể đóng kín được các cửa khí ở ĐCĐT 4 kỳ?",
        answer: "Lò xo xu páp",
    },
    {
        question: "Cơ cấu phối khí gồm những chi tiết nào?",
        answer: "Xu páp, đòn bẩy, đũa đẩy, cò mổ, trục cò mổ, trục cam và cam, cặp bánh răng phân phối",
    },
    {
        question: "Ngoài các công dụng là bôi trơn các bề mặt ma sát, làm mát các chi tiết, bao kín các khe hở thì dầu bôi trơn còn có công dụng là:",
        answer: "Tẩy rửa các bề mặt ma sát",
    },
    {
        question: "Khi giữa hai bề mặt ma sát hoàn toàn không có dầu nhờn bôi trơn, ta gọi đó là loại ma sát gì?",
        answer: "Ma sát khô",
    },
    {
        question: "Khi giữa hai bề mặt ma sát luôn luôn có một lớp dầu nhờn bôi trơn, ta gọi đó là loại ma sát gì?",
        answer: "Ma sát ướt",
    },
    {
        question: "Trong nhiều phương án bôi trơn cho động cơ. Phương án nào sau đây được sử dụng chủ yếu cho việc bôi trơn trong động cơ đốt trong trên ôtô?",
        answer: "Bôi trơn cưỡng bức cácte ướt",
    },
    {
        question: "Trong nhiều phương án bôi trơn cho động cơ. Phương án nào sau đây được sử dụng chủ yếu cho việc bôi trơn trong động cơ xăng hai thì?",
        answer: "Bôi trơn bằng cách pha dầu nhờn vào nhiên liệu",
    },
    {
        question: "Trên một số động cơ Diesel dùng trên máy ủi đất, máy kéo, tàu thủy. Người ta sử dụng phương pháp bôi trơn nào sau đây?",
        answer: "Bôi trơn cưỡng bức cácte khô",
    },
    {
        question: "Trong phương pháp bôi trơn bằng cách pha dầu nhờn vào nhiên liệu. Dầu nhờn được pha vào xăng với tỷ lệ nào sau đây?",
        answer: "1/20",
    },
    {
        question: "Có rất nhiều loại lọc nhớt đã từng được sử dụng trên động cơ đốt trong. Hiên nay loại lọc nào sau đây được sử dụng chủ yếu trên động cơ đốt trong trên ôtô:",
        answer: "Bầu lọc thấm (giấy)",
    },
    {
        question: "Công dụng của bơm dầu nhờn trong động cơ đốt trong là gì?",
        answer: "Cung cấp liên tục dầu nhờn có áp suất cao đến các mặt ma sát để bôi trơn",
    },
    {
        question: "Trong rất nhiều loại bơm nhớt được sử dụng, loại bơm nhớt nào sau đây được sử dụng chủ yếu trong hệ thống bôi trơn của động cơ ôtô?",
        answer: "Bơm bánh răng",
    },
    {
        question: "Trên động cơ ô tô máy kéo ngày nay thường dùng loại dầu bôi trơn nào sau đây?",
        answer: "SAE 40",
    },
    {
        question: "Áp suất dầu bôi trơn trên động cơ ôtô thường nằm trong khoảng:",
        answer: "Từ 0,5 ",
    },
    {
        question: "Để đảm bảo áp suất dầu bôi trơn trên động cơ ôtô nằm trong giới hạn cho phép thì chi tiết nào trong HTBT làm nhiệm vụ này:",
        answer: "Van điều áp",
    },
    {
        question: "Để đảm bảo luôn có dầu bôi trơn trên động cơ cho dù lọc nhớt có bị ngẹt, thì chi tiết nào trong HTBT làm nhiệm vụ này:",
        answer: "Van an toàn",
    },
    {
        question: "Công dụng của van điều áp trong hệ thống bôi trơn là?",
        answer: "Điều chỉnh  áp suất không vượt quá mức cho phép",
    },
    {
        question: "Dầu bôi trơn có thể đi qua buồng đốt bằng hai đường là thông qua xéc măng và:",
        answer: "Qua xupáp hút",
    },
    {
        question: "Sự lựa chọn dầu bôi trơn phải căn cứ vào các yếu tố sau:",
        answer: "Do nhà sản xuất qui định",
    },
    {
        question: "Dầu bôi trơn mà xe gắn máy thông thường sử dụng:",
        answer: "SAE 15W40",
    },
    {
        question: "Hệ thống bôi trơn:",
        answer: "Lubrican system",
    },
    {
        question: "Hình bên thể hiện :",
        answer: "Bầu lọc thấm",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Bầu lọc ly tâm",
    },
    {
        question: "API nghĩa là:",
        answer: "Chỉ số phẩm cấp dầu nhờn SE, SF,SG,SJ…",
    },
    {
        question: "SAE nghĩa là:",
        answer: "Society of Automotive Engineers",
    },
    {
        question: "Dầu có phẩm cấp API (SF,SG,SJ..) tăng:",
        answer: ". Các chỉ tiêu có lợi cho khả năng bôi trơn tăng",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Bơm dầu bánh răng ăn khớp ngoài",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Bơm dầu bánh răng ăn khớp trong",
    },
    {
        question: "Hình bên thể hiện:",
        answer: "Bơm dầu kiểu trục vít",
    },
    {
        question: "Đưa nhớt đi tắt đến mạch dầu chính khi nhớt còn nguội là nhờ tác dụng của?",
        answer: "Van an toàn",
    },
    {
        question: "Người ta pha dầu bôi trơn vào xăng ở động cơ 2 kỳ trên xe máy nhằm mục đích gì?",
        answer: "Bôi trơn và làm mát động cơ",
    },
    {
        question: "Trong hệ thống bôi trơn cưỡng bức, nếu bầu lọc tinh bị tắc, van an toàn bị hỏng thì xảy ra hiện tượng gì?",
        answer: "Không có dầu bôi trơn lên đường dầu chính",
    },
    {
        question: "Van an toàn trong hệ thống bôi trơn tuần hoàn cưỡng bức được mắc?",
        answer: "Song song với van khống chế",
    },
    {
        question: "Dầu bôi trơn dùng lâu phải thay vì lý do gì?",
        answer: "Dầu bôi trơn bị bẩn và độ nhớt giảm",
    },
    {
        question: "Trong nguyên lý làm việc của hệ thống bôi trơn cưỡng bức, van khống chế lượng dầu qua két đóng lại để dầu đi qua két khi nào?",
        answer: "Nhiệt độ dầu cao quá giới hạn",
    },
    {
        question: "Trong động cơ xăng, HTLM có nhiệm vụ giữ ổn định nhiệt độ của động cơ, tuy nhiên nếu động cơ quá mát thì động cơ sẽ:",
        answer: "Tổn hao nhiên liệu",
    },
    {
        question: "Trong động cơ xăng, HTLM có nhiệm vụ giữ ổn định nhiệt độ của động cơ, tuy nhiên nếu động cơ quá nóng thì động cơ sẽ ?",
        answer: "Có thể gây ra hiện tượng kích nổ",
    },
    {
        question: "Trên động cơ ôtô thường sử dụng phương pháp làm mát nào sau đây:",
        answer: "HTLM kiểu tuần hoàn cưỡng bức",
    },
    {
        question: "Nhiệt độ làm mát động cơ thích hợp nhất là bao nhiêu ?",
        answer: "Từ 80",
    },
    {
        question: "Nhiệm vụ của quạt gió trong động cơ đốt trong dùng để làm gì ?",
        answer: "Hút gió làm mát két nước và đẩy hơi nóng từ động cơ ra ngoài",
    },
    {
        question: "Két nước trong động cơ đốt trong dùng để làm gì ?",
        answer: "Hạ nhiệt độ của nước từ động cơ ra rồi lại đưa trở vào làm mát động cơ",
    },
    {
        question: "Công dụng của van hằng nhiệt trong hệ thống làm mát là ?",
        answer: "Tự động khống chế nhiệt độ động cơ ổn định",
    },
    {
        question: "Van hằng nhiệt trong hệ thống làm mát đóng mở được là nhờ:",
        answer: "Bơm ly tâm",
    },
    {
        question: "Van hằng nhiệt nhiệt có thể tự động điều tiết, giữ nhiệt độ nước trong một phạm vi nhất định và thường được bố trí ở :",
        answer: "Giữa đường nước từ nắp máy ra két nước",
    },
];
