if(empty($_POST['username']) || empty($_POST['password'])) {
    echo "<script>alert('用户名或密码不能为空！'); window.location.href='index.html';</script>";
    exit();
}