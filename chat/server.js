const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// public 폴더의 정적 파일 제공
app.use(express.static(path.join(__dirname, 'public')));

let waitingQueue = []; // 매칭 대기 중인 소켓 ID 배열
const userRooms = new Map(); // 각 소켓이 속한 방 ID 저장 (socket.id -> roomId)

io.on('connection', (socket) => {
    console.log(`유저 접속: ${socket.id}`);

    // 1. 매칭 시작 요청
    socket.on('find_partner', () => {
        // 이미 방에 있다면 기존 방에서 나가기 처리
        leaveCurrentRoom(socket);

        // 대기열에 이미 본인이 있다면 중복 추가 방지
        if (waitingQueue.includes(socket.id)) return;

        if (waitingQueue.length > 0) {
            // 대기열에서 첫 번째 유저 꺼내기
            const partnerId = waitingQueue.shift();
            const partnerSocket = io.sockets.sockets.get(partnerId);

            // 상대방이 여전히 접속 중인지 확인
            if (partnerSocket) {
                const roomId = `room_${socket.id}_${partnerId}`;
                
                socket.join(roomId);
                partnerSocket.join(roomId);

                userRooms.set(socket.id, roomId);
                userRooms.set(partnerId, roomId);

                // 양쪽 유저에게 매칭 성공 알림
                io.to(roomId).emit('matched', { roomId });
                console.log(`매칭 성사: ${socket.id} <-> ${partnerId}`);
            } else {
                // 상대방이 나갔다면 본인을 대기열에 추가
                waitingQueue.push(socket.id);
                socket.emit('waiting');
            }
        } else {
            // 대기열이 비어있으면 본인을 대기열에 추가
            waitingQueue.push(socket.id);
            socket.emit('waiting');
        }
    });

    // 2. 메시지 전송
    socket.on('send_message', (message) => {
        const roomId = userRooms.get(socket.id);
        if (roomId) {
            // 본인을 제외한 방의 상대방에게 메시지 전달
            socket.to(roomId).emit('receive_message', message);
        }
    });

    // 3. 입력 중(Typing) 상태 전달
    socket.on('typing', (isTyping) => {
        const roomId = userRooms.get(socket.id);
        if (roomId) {
            socket.to(roomId).emit('partner_typing', isTyping);
        }
    });

    // 4. 대화 종료(나가기) 요청
    socket.on('leave_chat', () => {
        leaveCurrentRoom(socket);
    });

    // 5. 브라우저 종료 등 연결 끊김 처리
    socket.on('disconnect', () => {
        console.log(`유저 접속 해제: ${socket.id}`);
        // 대기열에서 제거
        waitingQueue = waitingQueue.filter(id => id !== socket.id);
        // 방에서 제거 및 상대방에게 알림
        leaveCurrentRoom(socket);
    });

    // 방 나가기 공통 함수
    function leaveCurrentRoom(userSocket) {
        const roomId = userRooms.get(userSocket.id);
        if (roomId) {
            // 상대방에게 대화 종료 알림
            userSocket.to(roomId).emit('partner_disconnected');
            
            // 방에 있던 모든 유저의 매핑 정보 초기화
            const clients = io.sockets.adapter.rooms.get(roomId);
            if (clients) {
                for (const clientId of clients) {
                    const clientSocket = io.sockets.sockets.get(clientId);
                    if (clientSocket) clientSocket.leave(roomId);
                    userRooms.delete(clientId);
                }
            }
        }
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`서버가 ${PORT} 포트에서 실행 중입니다.`);
});