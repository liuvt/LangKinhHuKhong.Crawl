LĂNG KÍNH HƯ KHÔNG CRAWL v4.3 (update)

Nguồn: Novel543, IXDZS, TWKan, WFXS, KiemHiep.
KiemHiep: quét tự động mọi trang mục lục /truyen/{slug} -> /truyen/{slug}/trang-{n}; tải /truyen/{slug}/chuong-{n}.

LĂNG KÍNH HƯ KHÔNG CRAWL v4.2 (update)

Nguồn: Novel543, IXDZS, TWKan, WFXS.
WFXS: quét /booklist/{id}.html; tải /xiaoshuo/{id}/{chapterId}/.
Cài: chrome://extensions -> Developer mode -> Load unpacked.
Thử 3 chương trước khi tải hàng loạt.

LĂNG KÍNH HƯ KHÔNG CRAWL v4.1.1 (update)

TWKan: tự bấm #loadmore (LoadMore()), chờ chương được tải vào #allchapter, kiểm tra số chương trước khi lưu.
Các tính năng Novel543, IXDZS, tick chương, tải lại, export giữ nguyên.

- Lăng Kính Hư Không Crawl v4.1
Thêm TWKan: https://twkan.com/book/82888/index.html
Nguồn: Novel543, IXDZS, TWKan.
Luồng: Chọn website -> nhập URL -> Crawl -> tick chương -> Download -> Export TXT.
Re-Download chỉ thay thế nội dung khi tải thành công.
Dữ liệu phiên bản 4.0 được giữ nguyên (storage key lkh_crawl_v4).
TWKan: nếu mục lục bị thu gọn, mở trang và mở rộng danh sách trước khi quét. Không xác nhận đã thử chạy thực tế trong Chrome.

LĂNG KÍNH HƯ KHÔNG CRAWL v4.0

CÀI ĐẶT
1. Giải nén ZIP ra thư mục cố định.
2. Chrome > chrome://extensions > bật Developer mode > Load unpacked.
3. Chọn thư mục lang-kinh-hu-khong-crawl-v4.
4. Nhấn icon để mở Side Panel.

CÁCH DÙNG
1. Chọn Novel543 hoặc IXDZS.
2. Dán URL mục lục truyện (Novel543: /MA_TRUYEN/dir, IXDZS: /read/MA_TRUYEN/).
3. Crawl mục lục.
4. Tick chương cần tải, có thể lọc theo tên/số chương/trạng thái.
5. Download đã chọn. Re-Download chỉ tải lại các chương đã tick; giữ bản cũ nếu tải lại thất bại.
6. Export TXT: nếu có tick thì xuất các chương đã tick và tải thành công, nếu không tick thì xuất mọi chương hoàn thành.
7. Báo cáo lỗi: xuất các chương trạng thái lỗi. Delete data: xóa riêng dữ liệu truyện đang chọn.

LƯU Ý
- Các chương được lưu trong chrome.storage.local của tiện ích, không đồng bộ với trình duyệt khác.
- Novel543 nhiều trang: dò _2.html, _3.html..., dừng khi nội dung trùng; không ghi lại phần trùng.
- HTTP 500, 403, 429: tạm dừng lượt tải. Không coi HTTP lỗi là trang cuối.
- Tránh yêu cầu liên tục khi website lỗi. Chỉ tải nội dung bạn có quyền sử dụng.
- Chưa kiểm thử tự động trên trình duyệt Chrome với website đang hoạt động; hãy thử 2-3 chương trước.

