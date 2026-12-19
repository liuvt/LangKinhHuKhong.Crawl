LĂNG KÍNH HƯ KHÔNG CRAWL v4.4.1 (update)

Novel543: sửa lỗi race condition khi mở tab nền (about:blank -> /dir), ưu tiên đọc trực tiếp từ tab mục lục đang mở trên Chrome, phát hiện màn hình xác minh Cloudflare để hướng dẫn người dùng xác minh trên tab chính, làm sạch hậu tố "章節列表" khỏi tên truyện và tối ưu tải chương nhiều trang (tránh lỗi chuyển hướng ở _2.html).

LĂNG KÍNH HƯ KHÔNG CRAWL v4.4.0 (update)

Nguồn: Novel543, IXDZS (ixdzs.tw / ixdzs8.com), TWKan, WFXS, KiemHiep, 18MH (18mh.net).
18MH: quét /novel/detail/{id}, tự động bấm nút "全部展开" ([data-jm-dt-expand]), lấy toàn bộ chương theo đúng thứ tự data-chapter-no; tải nội dung chương tại /novel_chapter/{id}/{chapterNo}.html (.article.jm-rd-text).

LĂNG KÍNH HƯ KHÔNG CRAWL v4.3.2 (update)

IXDZS: hỗ trợ đầy đủ các tên miền chính thức của IXDZS (ixdzs.tw, ixdzs8.com, ixdzs.hk, ixdzs8.tw), giữ nguyên domain bản giản thể/phồn thể đang mở, tự động nhận diện nguồn khi dán URL và loại bỏ dòng metadata (.chapter-meta) cùng nút "立即阅读".

LĂNG KÍNH HƯ KHÔNG CRAWL v4.3.1 (update)

IXDZS: tự động gọi POST /novel/html để nạp toàn bộ danh sách chương (thay vì chỉ ~100 chương thu gọn ban đầu) và loại bỏ nút "立即閱讀" bị trùng.

LĂNG KÍNH HƯ KHÔNG CRAWL v4.3 (update)

- Nguồn: Novel543, IXDZS, TWKan, WFXS, KiemHiep.
- KiemHiep: quét tự động mọi trang mục lục /truyen/{slug} -> /truyen/{slug}/trang-{n}; tải /truyen/{slug}/chuong-{n}.
- Nâng cấp toàn bộ các trang nguồn (Novel543, IXDZS, TWKan, WFXS, KiemHiep):
  + Kế bên cảnh báo lỗi của từng chương lỗi (cả trong danh sách chương và trong Khung cảnh báo chương lỗi) có nút "↻ Tải lại" riêng cho từng chương lỗi, kèm nút "↻ Tải lại tất cả lỗi".
  + Khi tải mới hoặc tải lại bất kỳ chương lỗi nào, hệ thống tự động tìm đúng vị trí index tương ứng trong mảng chapters (b.chapters[idx]) và cập nhật trực tiếp tại vị trí đó để tuyệt đối không bao giờ lệch thứ tự chương.
  + Trong suốt quá trình tải và tải lại, dữ liệu được giữ chuẩn trong mảng chapters; chỉ sau khi bấm Export mới duyệt mảng theo đúng thứ tự index để ghép và đặt vào file .MD (⇩ Export MD) hoặc .TXT (⇩ Export TXT).

LĂNG KÍNH HƯ KHÔNG CRAWL v4.2 (update)

Nguồn: Novel543, IXDZS, TWKan, WFXS.
WFXS: quét /booklist/{id}.html; tải /xiaoshuo/{id}/{chapterId}/.
Cài: chrome://extensions -> Developer mode -> Load unpacked.
Thử 3 chương trước khi tải hàng loạt.

LĂNG KÍNH HƯ KHÔNG CRAWL v4.1.1 (update)

TWKan: tự bấm #loadmore (LoadMore()), chờ chương được tải vào #allchapter, kiểm tra số chương trước khi lưu.
Các tính năng Novel543, IXDZS, tick chương, tải lại, export giữ nguyên.
