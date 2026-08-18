# Hướng dẫn Deploy BabelTower

## 1. Cấu hình Firebase
BabelTower dùng chung Firebase với PushUp Slayer. Bạn **không cần** thêm domain mới nếu bạn dùng chung domain `storyoftri.xyz` cho cả 2 game (vì cấp cha đã được add). 
Nhưng nếu bạn muốn chắc chắn, hãy làm lại bước cũ:
1. Vào Firebase Console -> PushUp Slayer.
2. Authentication -> Settings -> Authorized domains.
3. Thêm `babeltower.storyoftri.xyz`.

## 2. GitHub Secrets
BabelTower đã được cấu hình Workflow `.github/workflows/deploy.yml`. 
Hãy tạo repo BabelTower trên GitHub và thêm 4 secret giống y hệt lúc làm PushUp:
- `DOCKERHUB_USERNAME`
- `DOCKERHUB_PASSWORD`
- `SSH_PRIVATE_KEY` (Key để SSH vào IP `115.73.218.193`)
- `SSH_PASS` (Mật khẩu lệnh sudo `vutri` trên VPS)

## 3. Cấu hình VPS và Nginx
Truy cập vào trang quản lý Tên miền (Cloudflare/GoDaddy/...) và thêm 1 record A (hoặc CNAME):
- Name: `babeltower`
- Target IP: `115.73.218.193`

Đăng nhập vào VPS (`ssh vutri@115.73.218.193`), sau đó copy file Nginx:
```bash
# Upload file nginx từ máy bạn lên VPS
scp nginx/babeltower.storyoftri.xyz.conf vutri@115.73.218.193:/tmp/

# Di chuyển vào đúng thư mục trên VPS
ssh vutri@115.73.218.193
sudo cp /tmp/babeltower.storyoftri.xyz.conf /etc/nginx/sites-available/
sudo ln -sf /etc/nginx/sites-available/babeltower.storyoftri.xyz.conf /etc/nginx/sites-enabled/

# Cài SSL tự động với Certbot
sudo certbot --nginx -d babeltower.storyoftri.xyz
```

## 4. Bắt đầu Deploy
Mọi thứ đã setup xong trong `.github/workflows/deploy.yml`.
Chỉ cần bạn commit và push code này lên nhánh `deploy/develop`, GitHub Actions sẽ tự động:
1. Build Node.js Server & Client vào Docker image.
2. Push lên Docker Hub repository `babeltower`.
3. Pull và chạy docker compose ở port `25571` trên VPS.
